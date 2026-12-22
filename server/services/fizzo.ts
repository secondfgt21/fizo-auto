import type { Browser, BrowserContext, Page, Locator } from "playwright";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { globalDebugState } from "./debug";
import { selectors } from "../config/selectors";

const STORAGE_DIR = path.join(process.cwd(), "storage");
const COOKIES_DIR = path.join(STORAGE_DIR, "cookies");
const LOGS_DIR = path.join(STORAGE_DIR, "logs");
const SCREENSHOTS_DIR = path.join(LOGS_DIR, "screenshots");
const HTML_DIR = path.join(LOGS_DIR, "html");
const TRACES_DIR = path.join(LOGS_DIR, "traces");
const REPORTS_DIR = path.join(LOGS_DIR, "reports");

const DEFAULT_ACTION_TIMEOUT_MS = 12_000;
const DEFAULT_NAV_TIMEOUT_MS = 20_000;

let cachedEncryptionKey: Buffer | null = null;
const IV_LENGTH = 16;

function getEncryptionKey(): Buffer {
    if (!cachedEncryptionKey) {
        cachedEncryptionKey = crypto.scryptSync("fizzo-manager-secret", "salt", 32);
    }
    return cachedEncryptionKey;
}

async function loadChromium() {
    try {
        const pw = await import("playwright");
        if (!pw?.chromium) {
            throw new Error("Modul Playwright tidak tersedia atau tidak memiliki chromium.");
        }
        return pw.chromium;
    } catch (e: any) {
        throw new Error(
            `Gagal memuat Playwright: ${e?.message || e}. Pastikan Chromium sudah terinstal (npm run install:browsers).`
        );
    }
}

function resolveChromiumExecutable(chromium: any): string | undefined {
    const candidates: string[] = [];

    if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
        candidates.push(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH);
    }

    try {
        const defaultPath = chromium.executablePath?.();
        if (defaultPath && fs.existsSync(defaultPath)) {
            return defaultPath;
        }
    } catch {}

    const baseDirs = [
        process.env.PLAYWRIGHT_BROWSERS_PATH,
        "/ms-playwright",
        path.join(process.env.HOME || "", ".cache", "ms-playwright"),
    ].filter((d): d is string => Boolean(d));

    for (const baseDir of baseDirs) {
        try {
            if (!fs.existsSync(baseDir)) continue;
            candidates.push(path.join(baseDir, "chrome-headless-shell-linux64", "chrome-headless-shell"));
            const entries = fs.readdirSync(baseDir).sort().reverse();
            for (const entry of entries) {
                if (entry.startsWith("chromium_headless_shell-")) {
                    candidates.push(
                        path.join(baseDir, entry, "chrome-headless-shell-linux64", "chrome-headless-shell")
                    );
                }
                if (entry.startsWith("chromium-")) {
                    candidates.push(path.join(baseDir, entry, "chrome-linux", "chrome"));
                    candidates.push(path.join(baseDir, entry, "chrome-linux64", "chrome"));
                }
            }
        } catch {}
    }

    candidates.push("/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome");

    for (const candidate of candidates) {
        try {
            if (candidate && fs.existsSync(candidate)) {
                return candidate;
            }
        } catch {}
    }

    return undefined;
}

function encrypt(text: string) {
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv("aes-256-cbc", getEncryptionKey(), iv);
    let encrypted = cipher.update(text);
    encrypted = Buffer.concat([encrypted, cipher.final()]);
    return iv.toString("hex") + ":" + encrypted.toString("hex");
}

function decrypt(text: string) {
    const textParts = text.split(":");
    const iv = Buffer.from(textParts.shift()!, "hex");
    const encryptedText = Buffer.from(textParts.join(":"), "hex");
    const decipher = crypto.createDecipheriv("aes-256-cbc", getEncryptionKey(), iv);
    let decrypted = decipher.update(encryptedText);
    decrypted = Buffer.concat([decrypted, decipher.final()]);
    return decrypted.toString();
}

function escapeRegex(str: string): string {
    return str.replace(/[.*+?^$|()[\]{}\\]/g, "\\$&");
}

const PROMO_MODAL_REGEX = /Fitur Baru|format tebal atau miring/i;
// Dicocokkan terhadap teks yang sudah dinormalisasi (lowercase, spasi tunggal)
const DRAFT_RECOVERY_REGEX = /memulihkan teks|belum disimpan|tidak,?\s*terima kasih/;

/** Semua `.arco-modal-wrapper` yang benar-benar terlihat (bukan hanya .first()). */
async function getVisibleModalWrappers(page: Page): Promise<Locator[]> {
    if (page.isClosed()) return [];
    const all = await page.locator(selectors.modalWrapper).all().catch(() => [] as Locator[]);
    const visible: Locator[] = [];
    for (const w of all) {
        if (await w.isVisible().catch(() => false)) visible.push(w);
    }
    return visible;
}

async function describeModalWrapper(
    wrapper: Locator
): Promise<{ text: string; buttons: string[]; norm: string }> {
    const inner = await wrapper.innerText({ timeout: 500 }).catch(() => "");
    const content = await wrapper.textContent({ timeout: 500 }).catch(() => "");
    const text = (inner || content || "").replace(/\s+/g, " ").trim().slice(0, 300);
    // Gabungan innerText + textContent (dinormalisasi, lowercase) agar matching rule tahan terhadap spasi/newline
    const norm = `${inner || ""} ${content || ""}`.replace(/\s+/g, " ").trim().toLowerCase();
    const buttons = await wrapper
        .locator("button, [role='button'], .arco-modal-close-icon, .arco-modal-close-btn")
        .evaluateAll((els) => els.map((e) => (e as HTMLElement).outerHTML.slice(0, 200)))
        .catch(() => [] as string[]);
    return { text, buttons, norm };
}

/** Cetak isi modal penghalang (innerText ≤300 char + HTML tombol) agar jelas ini popup apa. */
async function logBlockingModals(page: Page, context: string): Promise<void> {
    const wrappers = await getVisibleModalWrappers(page);
    if (wrappers.length === 0) {
        console.log(`[Fizzo] [Modal] ${context}: tidak ada .arco-modal-wrapper visible.`);
        return;
    }
    for (let i = 0; i < wrappers.length; i++) {
        const { text, buttons } = await describeModalWrapper(wrappers[i]);
        console.log(
            `[Fizzo] [Modal] ${context} #${i + 1}/${wrappers.length}\n  innerText: "${text}"\n  tombol: ${JSON.stringify(buttons)}`
        );
    }
}

/** Hapus paksa wrapper + mask promo, kembalikan pointer-events/overflow body. HANYA untuk popup promo yang dikenal. */
async function forceRemoveModalWrapper(wrapper: Locator, page: Page): Promise<void> {
    await wrapper
        .evaluate((el) => {
            const parent = el.parentElement;
            const mask = el.previousElementSibling;
            if (mask && /arco-modal-mask/.test((mask as HTMLElement).className || "")) mask.remove();
            parent?.querySelectorAll(".arco-modal-mask").forEach((m) => m.remove());
            el.remove();
            document.body.style.pointerEvents = "";
            document.body.style.overflow = "";
            document.body.classList.remove("arco-modal-open");
        })
        .catch(() => {});
    await page.waitForTimeout(50);
}

let lastLoggedLocalStorage: string | null = null;

/**
 * Menutup popup pengganggu (mis. modal "Fitur Baru" dengan tombol "Pahami").
 * - Cepat: jika tidak ada `.arco-modal-wrapper` visible, langsung return (beberapa ms).
 * - Memeriksa SEMUA wrapper visible; mencatat isi modal ke log.
 * - Urutan: klik tombol tutup (timeout 600ms) -> Escape -> tunggu hidden/detached (1500ms).
 * - Fallback hapus paksa hanya untuk popup promo "Fitur Baru"; modal tak dikenal -> throw Error beserta teksnya.
 * - `protectScheduling` (default true): jangan sentuh modal penjadwalan "Bab Terbit".
 */
export async function dismissPopups(
    page: Page,
    opts: { protectScheduling?: boolean } = {}
): Promise<boolean> {
    if (page.isClosed()) return false;
    const protectScheduling = opts.protectScheduling ?? true;

    let dismissedAny = false;

    for (let round = 0; round < 3; round++) {
        const wrappers = await getVisibleModalWrappers(page);
        if (wrappers.length === 0) return dismissedAny;

        let handledThisRound = false;

        for (const wrapper of wrappers) {
            if (!(await wrapper.isVisible().catch(() => false))) continue;

            if (protectScheduling) {
                const isScheduling =
                    (await wrapper.locator(selectors.schedulingModalIndicator).count().catch(() => 0)) > 0;
                if (isScheduling) continue;
            }

            const { text, buttons, norm } = await describeModalWrapper(wrapper);
            console.log(
                `[Fizzo] [Modal] Popup terdeteksi\n  innerText: "${text}"\n  tombol: ${JSON.stringify(buttons)}`
            );
            const isPromo = PROMO_MODAL_REGEX.test(text);

            // Rule: modal "pulihkan teks yang belum disimpan" -> SELALU klik "Tidak, terima kasih" (jangan "Pemulihan")
            if (DRAFT_RECOVERY_REGEX.test(norm)) {
                console.log("[Fizzo] Modal pemulihan draf terdeteksi, mengklik 'Tidak, terima kasih'...");
                let declineBtn = wrapper.getByRole("button", { name: /tidak,?\s*terima\s*kasih/i }).first();
                if ((await declineBtn.count().catch(() => 0)) === 0) {
                    declineBtn = wrapper.locator('button:has-text("Tidak, terima kasih")').first();
                }
                if ((await declineBtn.count().catch(() => 0)) === 0) {
                    declineBtn = wrapper.locator("button").filter({ hasText: /tidak.*terima\s*kasih/i }).first();
                }
                if ((await declineBtn.count().catch(() => 0)) === 0) {
                    throw new Error(
                        `Modal pemulihan draf terdeteksi tetapi tombol "Tidak, terima kasih" tidak ditemukan. Isi modal: "${text}" | Tombol: ${JSON.stringify(buttons)}`
                    );
                }
                try {
                    await declineBtn.click({ timeout: 1_000 });
                } catch {
                    // Fallback: klik via event DOM jika tertutup animasi/overlay
                    await declineBtn.dispatchEvent("click", undefined, { timeout: 1_000 }).catch(() => {});
                }
                let closed = await wrapper
                    .waitFor({ state: "hidden", timeout: 2_000 })
                    .then(() => true)
                    .catch(() => false);
                if (!closed && (await wrapper.isVisible().catch(() => false))) {
                    await declineBtn.dispatchEvent("click", undefined, { timeout: 1_000 }).catch(() => {});
                    closed = await wrapper
                        .waitFor({ state: "hidden", timeout: 2_000 })
                        .then(() => true)
                        .catch(() => false);
                }
                if (!closed) {
                    throw new Error(`Modal pemulihan draf tidak menutup setelah klik "Tidak, terima kasih". Isi modal: "${text}"`);
                }
                dismissedAny = true;
                handledThisRound = true;
                continue;
            }

            // Snapshot localStorage sebelum klik (untuk mengetahui key "sudah dilihat" milik Fizzo)
            const lsBefore = isPromo
                ? await page
                      .evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(localStorage))))
                      .catch(() => "{}")
                : null;

            // 1) Klik tombol tutup yang cocok
            let clicked = false;

            // 0) Tombol "Konfirmasi" (mis. modal Notifikasi moderasi dengan countdown "Konfirmasi (5s)")
            const konfirmasiBtn = wrapper
                .locator("button")
                .filter({ hasText: /Konfirmasi/i })
                .first();
            if (
                (await konfirmasiBtn.count().catch(() => 0)) > 0 &&
                (await konfirmasiBtn.isVisible().catch(() => false))
            ) {
                const isBtnDisabled = async () =>
                    konfirmasiBtn
                        .evaluate(
                            (el) =>
                                (el as HTMLButtonElement).disabled ||
                                el.classList.contains("arco-btn-disabled") ||
                                el.getAttribute("aria-disabled") === "true"
                        )
                        .catch(() => false);

                if (await isBtnDisabled()) {
                    const btnText = (await konfirmasiBtn.innerText({ timeout: 500 }).catch(() => "")) || "";
                    const secs = parseInt(btnText.match(/\((\d+)s\)/i)?.[1] ?? "6", 10);
                    const maxWaitMs = Math.min((secs + 4) * 1000, 15_000);
                    console.log(`[Fizzo] Tombol Konfirmasi disabled ("${btnText.trim()}"), menunggu maks ${maxWaitMs}ms...`);

                    const waitStart = Date.now();
                    let ready = false;
                    while (Date.now() - waitStart < maxWaitMs) {
                        if (page.isClosed()) return dismissedAny;
                        const enabled = await konfirmasiBtn.isEnabled().catch(() => false);
                        if (enabled && !(await isBtnDisabled())) {
                            ready = true;
                            break;
                        }
                        // modal mungkin hilang sendiri
                        if (!(await wrapper.isVisible().catch(() => false))) {
                            ready = true;
                            break;
                        }
                        await page.waitForTimeout(300);
                    }
                    if (!ready) {
                        throw new Error(
                            `Tombol Konfirmasi tetap disabled setelah ${maxWaitMs}ms. Isi modal: "${text}"`
                        );
                    }
                    console.log(`[Fizzo] Countdown selesai dalam ${Date.now() - waitStart}ms.`);
                }

                if (await wrapper.isVisible().catch(() => false)) {
                    await konfirmasiBtn.click({ timeout: 1_500 });
                    console.log("[Fizzo] ✓ Klik tombol popup: \"Konfirmasi\"");
                }
                clicked = true;
                const closed = await wrapper
                    .waitFor({ state: "hidden", timeout: 2_000 })
                    .then(() => true)
                    .catch(() => false);
                if (closed) {
                    dismissedAny = true;
                    handledThisRound = true;
                    continue;
                }
            }
            for (const label of selectors.popupDismissTexts) {
                const btn = wrapper
                    .locator("button, [role='button']")
                    .filter({ hasText: new RegExp(`^\\s*${escapeRegex(label)}\\s*$`, "i") })
                    .first();
                if ((await btn.count().catch(() => 0)) > 0 && (await btn.isVisible().catch(() => false))) {
                    try {
                        await btn.click({ timeout: 700 });
                        console.log(`[Fizzo] ✓ Klik tombol popup: "${label}"`);
                        clicked = true;
                        break;
                    } catch {
                        // coba kandidat berikutnya
                    }
                }
            }
            if (!clicked) {
                const closeBtn = wrapper.locator(selectors.modalCloseIcon).first();
                if ((await closeBtn.count().catch(() => 0)) > 0 && (await closeBtn.isVisible().catch(() => false))) {
                    try {
                        await closeBtn.click({ timeout: 700 });
                        console.log("[Fizzo] ✓ Klik ikon close popup");
                        clicked = true;
                    } catch {
                        // lanjut ke Escape
                    }
                }
            }

            // 2) Fallback Escape
            if (!clicked) {
                console.log("[Fizzo] Tidak ada tombol tutup yang cocok, mengirim Escape...");
                await page.keyboard.press("Escape").catch(() => {});
            }

            // 3) Wajib tunggu benar-benar hilang (animasi fade-out selesai)
            let gone = await wrapper
                .waitFor({ state: "hidden", timeout: 1_500 })
                .then(() => true)
                .catch(() => false);
            if (!gone) gone = !(await wrapper.isVisible().catch(() => false));

            // 4) Jika klik tidak mempan dan masih menempel -> coba Escape sekali lagi bila belum
            if (!gone && clicked) {
                await page.keyboard.press("Escape").catch(() => {});
                gone = await wrapper
                    .waitFor({ state: "hidden", timeout: 800 })
                    .then(() => true)
                    .catch(() => false);
            }

            // 5) Fallback hapus paksa — HANYA popup promo "Fitur Baru"
            if (!gone) {
                if (isPromo) {
                    console.warn("[Fizzo] Popup promo 'Fitur Baru' masih menempel, menghapus elemen dari DOM...");
                    await forceRemoveModalWrapper(wrapper, page);
                    gone = true;
                } else {
                    throw new Error(
                        `Modal tak dikenal menghalangi layar dan tidak bisa ditutup. Isi modal: "${text}" | Tombol: ${JSON.stringify(buttons)}`
                    );
                }
            }

            if (gone) {
                dismissedAny = true;
                handledThisRound = true;
            }

            // Bonus: catat key localStorage yang berubah setelah klik "Pahami" (sekali saja)
            if (isPromo && lsBefore !== null && lastLoggedLocalStorage === null) {
                const lsAfter = await page
                    .evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(localStorage))))
                    .catch(() => "{}");
                try {
                    const b = JSON.parse(lsBefore);
                    const a = JSON.parse(lsAfter);
                    const changed = Object.keys(a).filter((k) => b[k] !== a[k]);
                    lastLoggedLocalStorage = lsAfter;
                    console.log(
                        changed.length
                            ? `[Fizzo] [localStorage] Key berubah setelah menutup popup promo: ${JSON.stringify(
                                  Object.fromEntries(changed.map((k) => [k, String(a[k]).slice(0, 80)]))
                              )}`
                            : "[Fizzo] [localStorage] Tidak ada key localStorage yang berubah setelah menutup popup (flag mungkin disimpan di server/cookie)."
                    );
                } catch {}
            }
        }

        if (!handledThisRound) return dismissedAny;
    }

    return dismissedAny;
}

const MIN_CHAPTER_WORDS = 1000;
// Margin aman: Fizzo bisa menghitung kata sedikit berbeda dari split-whitespace
const WORD_COUNT_MARGIN = 2;

/** Hitung kata konsisten: split whitespace, abaikan token kosong. */
export function countWords(text: string): number {
    return text.trim().split(/\s+/).filter(Boolean).length;
}

// Frasa netral (kata asli, tanpa token tanda baca berdiri sendiri) agar menyatu dengan narasi
const PAD_PHRASES_MULTI = ["begitu kira-kira.", "seperti biasa.", "dalam diam.", "tanpa suara.", "sekali lagi."];
const PAD_PHRASES_SINGLE = ["perlahan.", "pelan-pelan.", "sejenak.", "lagi.", "saja."];

/**
 * Tambahkan kata netral di akhir paragraf terakhir hingga minimal `targetWords` kata.
 * Tidak mengubah teks jika sudah >= targetWords.
 */
export function padToWordCount(text: string, targetWords: number): { text: string; added: number } {
    const before = countWords(text);
    if (before >= targetWords) return { text, added: 0 };

    let out = text.replace(/\s+$/, "");
    let count = before;
    const pick = (arr: string[]) => arr[Math.floor(Math.random() * arr.length)];
    while (count < targetWords) {
        const remaining = targetWords - count;
        const phrase = remaining >= 2 && Math.random() < 0.5 ? pick(PAD_PHRASES_MULTI) : pick(PAD_PHRASES_SINGLE);
        out += " " + phrase;
        count += countWords(phrase);
    }
    return { text: out, added: count - before };
}

export class FizzoService {
    browser: Browser | null = null;
    context: BrowserContext | null = null;
    page: Page | null = null;
    private closingPromise: Promise<void> | null = null;
    private savedStorageState: any = null;

    async ensureBrowser(headless = true) {
        if (
            this.browser &&
            this.browser.isConnected() &&
            this.context &&
            this.page &&
            !this.page.isClosed()
        ) {
            return;
        }
        await this.close();
        await this.init(headless);
    }

    async restartBrowser(headless = true) {
        console.log("[Fizzo] Restarting browser to free RAM...");
        await this.close();
        await this.init(headless);
    }

    async init(headless = true) {
        const chromium = await loadChromium();
        const executablePath = resolveChromiumExecutable(chromium);
        if (executablePath) {
            console.log(`[Fizzo] Using Chromium executable: ${executablePath}`);
        }

        this.browser = await chromium.launch({
            headless,
            ...(executablePath ? { executablePath } : {}),
            args: [
                "--no-sandbox",
                "--disable-setuid-sandbox",
                "--disable-dev-shm-usage",
                "--disable-gpu",
                "--disable-extensions",
                "--disable-background-networking",
                "--disable-default-apps",
                "--mute-audio",
                "--no-first-run",
            ],
        });

        const cookiePath = path.join(COOKIES_DIR, "session.enc");
        let storageState: any;

        try {
            if (this.savedStorageState) {
                storageState = this.savedStorageState;
            } else if (fs.existsSync(cookiePath)) {
                const encrypted = fs.readFileSync(cookiePath, "utf-8");
                storageState = JSON.parse(decrypt(encrypted));
            }
        } catch (e) {
            console.error("[Fizzo] Failed to load cookies:", e);
        }

        this.context = await this.browser.newContext({
            storageState,
            viewport: { width: 1280, height: 720 },
            userAgent:
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            timezoneId: "Asia/Jakarta",
        });

        this.page = await this.context.newPage();
        this.page.setDefaultTimeout(DEFAULT_ACTION_TIMEOUT_MS);
        this.page.setDefaultNavigationTimeout(DEFAULT_NAV_TIMEOUT_MS);

        // HANYA blokir image, media, dan font agar loading cepat & hemat RAM tanpa merusak editor Fizzo
        await this.page.route("**/*", (route) => {
            const type = route.request().resourceType();
            if (type === "image" || type === "media" || type === "font") {
                return route.abort();
            }
            return route.continue();
        });

        // Listen for console (Developer Mode only)
        this.page.on("console", (msg) => {
            if (globalDebugState.isDeveloperMode) {
                globalDebugState.browserConsole.push({
                    type: msg.type(),
                    text: msg.text(),
                    time: new Date().toISOString(),
                });
                if (globalDebugState.browserConsole.length > 100) {
                    globalDebugState.browserConsole.shift();
                }
            }
        });

        // Listen for network (Developer Mode only)
        this.page.on("response", (response) => {
            if (globalDebugState.isDeveloperMode && response.request().resourceType() === "fetch") {
                globalDebugState.networkRequests.push({
                    method: response.request().method(),
                    url: response.url(),
                    status: response.status(),
                    time: new Date().toISOString(),
                });
                if (globalDebugState.networkRequests.length > 100) {
                    globalDebugState.networkRequests.shift();
                }
            }
        });
    }

    static saveRawCookies(cookiesString: string) {
        let parsed;
        try {
            parsed = JSON.parse(cookiesString);
        } catch {
            throw new Error("Format JSON tidak valid");
        }

        let storageState;
        if (Array.isArray(parsed)) {
            const mappedCookies = parsed.map((c) => ({
                name: c.name,
                value: c.value,
                domain: c.domain,
                path: c.path || "/",
                expires: c.expires || c.expirationDate || Math.floor(Date.now() / 1000) + 31536000,
                httpOnly: c.httpOnly || false,
                secure: c.secure || false,
                sameSite:
                    c.sameSite === "no_restriction" || c.sameSite === "None"
                        ? "None"
                        : c.sameSite === "lax" || c.sameSite === "Lax"
                        ? "Lax"
                        : "Strict",
            }));
            storageState = { cookies: mappedCookies, origins: [] };
        } else if (parsed.cookies && Array.isArray(parsed.cookies)) {
            storageState = parsed;
        } else {
            throw new Error("Format cookies tidak dikenali");
        }

        fs.mkdirSync(COOKIES_DIR, { recursive: true });
        fs.writeFileSync(path.join(COOKIES_DIR, "session.enc"), encrypt(JSON.stringify(storageState)));
    }

    async manualLogin() {
        await this.init(false);
        if (!this.page) throw new Error("Failed to init browser");
        try {
            await this.page.goto("https://author.fizzo.org/login", { waitUntil: "domcontentloaded" });
            await this.page.waitForURL(/.*\/main\/.*/, { timeout: 300_000 });
            if (this.context) {
                const state = await this.context.storageState();
                fs.mkdirSync(COOKIES_DIR, { recursive: true });
                fs.writeFileSync(path.join(COOKIES_DIR, "session.enc"), encrypt(JSON.stringify(state)));
            }
        } finally {
            await this.close();
        }
    }

    async checkLogin() {
        await this.init(true);
        if (!this.page) return false;
        try {
            await this.page.goto("https://fizzo.org/main/writer", {
                waitUntil: "domcontentloaded",
                timeout: 20_000,
            });
            const url = this.page.url();
            if (url.includes("login") || url === "https://fizzo.org/") {
                return false;
            }
            return true;
        } catch {
            return false;
        } finally {
            await this.close();
        }
    }

    async testConnection(url: string) {
        await this.init(true);
        if (!this.page) return { success: false, error: "Browser not initialized" };

        const debugInfo: any = {
            originalUrl: url,
            finalUrl: null,
            httpStatus: null,
            bookId: null,
            selectorsSearched: selectors,
            screenshotUrl: null,
            htmlUrl: null,
        };

        try {
            const response = await this.page.goto(url, {
                waitUntil: "domcontentloaded",
                timeout: 20_000,
            });

            debugInfo.httpStatus = response?.status();
            debugInfo.finalUrl = this.page.url();

            if (this.page.url().includes("login")) {
                await this.generateTestConnectionDebug(debugInfo, "test_connection_login_expired");
                return {
                    success: false,
                    error: "Halaman redirect ke login. Silakan login ulang atau perbarui cookies.",
                    debug: debugInfo,
                };
            }

            if (response && response.status() >= 400) {
                await this.generateTestConnectionDebug(debugInfo, `test_connection_http_${response.status()}`);
                return { success: false, error: `HTTP Error: ${response.status()}`, debug: debugInfo };
            }

            try {
                const urlObj = new URL(this.page.url());
                const bookIdParam = urlObj.searchParams.get("book_id");
                const match = urlObj.pathname.match(/\/chapters\/(\d+)/);
                debugInfo.bookId = bookIdParam || (match ? match[1] : null);
            } catch {}

            const titleElement = this.page.locator(selectors.novelTitle).first();
            try {
                await titleElement.waitFor({ state: "visible", timeout: 10_000 });
            } catch {
                await this.generateTestConnectionDebug(debugInfo, "test_connection_timeout");
                return {
                    success: false,
                    error: `Timeout: Elemen judul novel tidak ditemukan (${selectors.novelTitle}). Selector mungkin berubah atau halaman lambat.`,
                    debug: debugInfo,
                };
            }

            const title = await titleElement.textContent().catch(() => null);
            if (!title) {
                await this.generateTestConnectionDebug(debugInfo, "test_connection_not_found");
                return {
                    success: false,
                    error: "Novel tidak ditemukan. URL salah atau novel sudah dihapus.",
                    debug: debugInfo,
                };
            }

            const chapters = await this.page.locator(selectors.chapterItem).count().catch(() => 0);

            return {
                success: true,
                title: title.trim(),
                chapters,
                bookId: debugInfo.bookId,
                finalUrl: debugInfo.finalUrl,
                debug: debugInfo,
            };
        } catch (e: any) {
            await this.generateTestConnectionDebug(debugInfo, "test_connection_error");
            return { success: false, error: `Error tak terduga: ${e.message}`, debug: debugInfo };
        } finally {
            await this.close();
        }
    }

    private async generateTestConnectionDebug(debugInfo: any, prefix: string) {
        if (!this.page || this.page.isClosed()) return;
        try {
            const dateStr = new Date().toISOString().split("T")[0];
            const ssDir = path.join(SCREENSHOTS_DIR, dateStr, prefix);
            fs.mkdirSync(ssDir, { recursive: true });
            const ts = Date.now();
            const ssPath = path.join(ssDir, `screenshot_${ts}.png`);
            await this.page.screenshot({ path: ssPath, fullPage: true }).catch(() => {});
            debugInfo.screenshotUrl = `/api/debug/assets?path=${encodeURIComponent(ssPath)}`;

            fs.mkdirSync(HTML_DIR, { recursive: true });
            const htmlPath = path.join(HTML_DIR, `${prefix}_${ts}.html`);
            const htmlContent = await this.page.content().catch(() => "");
            fs.writeFileSync(htmlPath, htmlContent);
            debugInfo.htmlUrl = `/api/debug/assets?path=${encodeURIComponent(htmlPath)}`;
        } catch {}
    }

    private async getVisibleSchedulingModal(): Promise<Locator | null> {
        if (!this.page || this.page.isClosed()) return null;
        const modal = this.page
            .locator(`${selectors.modal}:visible`)
            .filter({ has: this.page.locator(selectors.schedulingModalIndicator) })
            .first();

        if ((await modal.count().catch(() => 0)) > 0 && (await modal.isVisible().catch(() => false))) {
            return modal;
        }

        // Fallback: modal aktif apa pun yang sedang visible (jika radio "Nanti" belum membuka picker)
        const anyModal = this.page.locator(`${selectors.modal}:visible`).first();
        if ((await anyModal.count().catch(() => 0)) > 0 && (await anyModal.isVisible().catch(() => false))) {
            return anyModal;
        }
        return null;
    }

    async close() {
        if (this.closingPromise) {
            return this.closingPromise;
        }

        this.closingPromise = (async () => {
            const ctx = this.context;
            const br = this.browser;
            this.page = null;
            this.context = null;
            this.browser = null;

            if (ctx) {
                // Simpan cookies + localStorage di memori agar restart periodik tidak memunculkan popup lagi
                try {
                    this.savedStorageState = await Promise.race([
                        ctx.storageState(),
                        new Promise<never>((_, rej) => setTimeout(() => rej(new Error("storageState timeout")), 3_000)),
                    ]);
                } catch {
                    // context mungkin sudah crash; pakai state sebelumnya
                }
                await ctx.close().catch(() => {});
            }
            if (br) {
                await br.close().catch(() => {});
            }
        })();

        try {
            await this.closingPromise;
        } finally {
            this.closingPromise = null;
        }
    }

    async uploadChapter(
        novelUrl: string,
        chapterNumber: number,
        _title: string,
        content: string,
        mode: "Draft" | "Scheduled Publish",
        publishDate?: Date,
        options?: { reuseBrowser?: boolean }
    ): Promise<boolean> {
        const reuseBrowser = options?.reuseBrowser ?? true;

        let processedContent = content;
        const originalWords = countWords(processedContent);
        if (originalWords < MIN_CHAPTER_WORDS) {
            const padded = padToWordCount(processedContent, MIN_CHAPTER_WORDS + WORD_COUNT_MARGIN);
            processedContent = padded.text;
            console.log(
                `[Fizzo] Chapter ${chapterNumber}: padded +${padded.added} words to ${countWords(processedContent)} (asli ${originalWords}, target ${MIN_CHAPTER_WORDS}+${WORD_COUNT_MARGIN} margin)`
            );
        }

        await this.ensureBrowser(true);
        if (!this.page || !this.context) return false;
        const page = this.page;

        const dateStr = new Date().toISOString().split("T")[0];
        const attemptPrefix = `chapter_${String(chapterNumber).padStart(4, "0")}`;

        let tracingStarted = false;
        if (globalDebugState.isDeveloperMode) {
            try {
                await this.context.tracing.start({ screenshots: true, snapshots: true, sources: true });
                tracingStarted = true;
            } catch {}
        }

        globalDebugState.chapterNumber = chapterNumber;
        globalDebugState.currentStepIndex = 0;
        globalDebugState.error = null;
        globalDebugState.errorScreenshotUrl = null;
        globalDebugState.errorHtmlUrl = null;
        globalDebugState.browserConsole = [];
        globalDebugState.networkRequests = [];
        globalDebugState.timeline = [];
        globalDebugState.totalSteps = mode === "Scheduled Publish" ? 13 : 8;

        const runStep = async (
            stepName: string,
            actionDesc: string,
            fn: () => Promise<void>,
            selectorToWait?: string,
            timeoutMs: number = DEFAULT_ACTION_TIMEOUT_MS
        ) => {
            globalDebugState.currentStepIndex++;
            globalDebugState.currentStepName = stepName;
            globalDebugState.currentAction = actionDesc;
            globalDebugState.waitingSelector = selectorToWait || "";
            globalDebugState.timeoutCounter = timeoutMs;

            const stepEntry: { name: string; durationMs: number; status: "success" | "failed" | "running" } = {
                name: stepName,
                durationMs: 0,
                status: "running",
            };
            globalDebugState.timeline.push(stepEntry);
            const startTime = Date.now();

            let lastError: any = null;
            let success = false;
            const maxRetries = Math.max(1, globalDebugState.maxRetries || 1);

            for (let retry = 1; retry <= maxRetries; retry++) {
                globalDebugState.retryCounter = retry;
                try {
                    await fn();
                    success = true;
                    break;
                } catch (e: any) {
                    lastError = e;
                    console.error(`[Fizzo] Step "${stepName}" gagal (percobaan ${retry}/${maxRetries}): ${e?.message || e}`);
                    if (retry < maxRetries && !page.isClosed()) {
                        await page.waitForTimeout(400);
                    }
                }
            }

            stepEntry.durationMs = Date.now() - startTime;

            if (!success) {
                stepEntry.status = "failed";
                throw {
                    stepName,
                    actionDesc,
                    error: lastError,
                    selector: selectorToWait,
                    timeout: timeoutMs,
                    timeElapsed: stepEntry.durationMs,
                };
            } else {
                stepEntry.status = "success";
            }
        };

        const generateErrorReport = async (errInfo: any) => {
            const errMsg = errInfo.error?.message || "";
            const errCategory = errMsg.includes("Timeout")
                ? "TIMEOUT"
                : errMsg.includes("Login")
                ? "LOGIN_EXPIRED"
                : "UNKNOWN_ERROR";

            const ssDir = path.join(SCREENSHOTS_DIR, dateStr, attemptPrefix);
            fs.mkdirSync(ssDir, { recursive: true });
            const ssPath = path.join(ssDir, `attempt_${globalDebugState.retryCounter}.png`);
            if (!page.isClosed()) {
                await page.screenshot({ path: ssPath, fullPage: true }).catch(() => {});
            }
            globalDebugState.errorScreenshotUrl = `/api/debug/assets?path=${encodeURIComponent(ssPath)}`;

            fs.mkdirSync(HTML_DIR, { recursive: true });
            const htmlPath = path.join(HTML_DIR, `${attemptPrefix}.html`);
            const htmlContent = !page.isClosed() ? await page.content().catch(() => "") : "";
            fs.writeFileSync(htmlPath, htmlContent);
            globalDebugState.errorHtmlUrl = `/api/debug/assets?path=${encodeURIComponent(htmlPath)}`;

            let tracePath = "N/A (Enable Dev Mode to record trace)";
            if (tracingStarted && this.context) {
                fs.mkdirSync(TRACES_DIR, { recursive: true });
                tracePath = path.join(TRACES_DIR, `${attemptPrefix}.zip`);
                await this.context.tracing.stop({ path: tracePath }).catch(() => {});
                tracingStarted = false;
            }

            fs.mkdirSync(REPORTS_DIR, { recursive: true });
            const ts = new Date().toISOString().replace(/[:.]/g, "");
            const reportPath = path.join(REPORTS_DIR, `error_report_${ts}.txt`);

            const reportContent = `
Novel: ${globalDebugState.novelName}
Chapter: ${String(chapterNumber).padStart(4, "0")}
Attempt: ${globalDebugState.retryCounter}
Current Step: ${errInfo.stepName}
Action: ${errInfo.actionDesc}
Reason: ${errInfo.error?.message || "Unknown"}
Selector: ${errInfo.selector || "N/A"}
Browser URL: ${!page.isClosed() ? page.url() : "N/A"}
Elapsed Time: ${errInfo.timeElapsed} ms
Category: ${errCategory}

Stack Trace:
${errInfo.error?.stack || ""}

Trace file: ${tracePath}
Screenshot: ${ssPath}
HTML Dump: ${htmlPath}
`;
            fs.writeFileSync(reportPath, reportContent.trim());

            globalDebugState.error = {
                stepName: errInfo.stepName,
                actionDesc: errInfo.actionDesc,
                message: errInfo.error?.message,
                stack: errInfo.error?.stack,
                selector: errInfo.selector,
                category: errCategory,
                reportFile: reportPath,
            };
        };

        const fastPasteContent = async (text: string) => {
            const editorLocator = page.locator(selectors.editorContent).first();
            await editorLocator.waitFor({ state: "visible", timeout: 12_000 });

            const pastedLength = await page.evaluate(
                ({ sel, value }) => {
                    const editor = document.querySelector(sel) as HTMLElement | null;
                    if (!editor) return -1;

                    editor.focus();
                    try {
                        document.execCommand("selectAll", false, undefined);
                        document.execCommand("delete", false, undefined);
                    } catch {}

                    // Method 1: Simulated clipboard paste event (instan untuk ProseMirror)
                    try {
                        const dt = new DataTransfer();
                        dt.setData("text/plain", value);
                        const pasteEvent = new ClipboardEvent("paste", {
                            clipboardData: dt,
                            bubbles: true,
                            cancelable: true,
                        });
                        editor.dispatchEvent(pasteEvent);
                        const len = (editor.textContent || "").trim().length;
                        if (len > 0) return len;
                    } catch {}

                    // Method 2: Native execCommand insertText (instan)
                    try {
                        const inserted = document.execCommand("insertText", false, value);
                        const len = (editor.textContent || "").trim().length;
                        if (inserted && len > 0) return len;
                    } catch {}

                    return 0;
                },
                { sel: selectors.editorContent, value: text }
            );

            if (pastedLength <= 0) {
                // Fallback ke Playwright fill() dengan timeout jelas (tidak menelan error)
                await editorLocator.click({ timeout: 5_000 });
                await editorLocator.fill(text, { timeout: 12_000 });

                const verifiedLen = await editorLocator.evaluate((el) => (el.textContent || "").trim().length);
                if (verifiedLen === 0) {
                    throw new Error("Gagal menempel isi chapter: konten editor .ProseMirror masih kosong.");
                }
            }
        };

        const waitForLiveWordCount = async (maxWaitMs = 600): Promise<number> => {
            const started = Date.now();
            let lastVal = 0;
            const counter = page.locator(selectors.wordCountIndicator).first();

            while (Date.now() - started < maxWaitMs) {
                if ((await counter.count().catch(() => 0)) > 0) {
                    const txt = await counter.innerText({ timeout: 500 }).catch(() => "");
                    const parsed = parseInt(txt.replace(/\D/g, ""), 10) || 0;
                    if (parsed >= 1000) return parsed;
                    if (parsed > 0) {
                        if (parsed === lastVal) return parsed;
                        lastVal = parsed;
                    }
                }
                await page.waitForTimeout(100);
            }
            return lastVal;
        };

        const uploadStart = Date.now();

        try {
            const novelBaseUrl = novelUrl.split("?")[0];

            await runStep(
                "Membuka halaman novel",
                "Buka URL",
                async () => {
                    const currentUrl = page.url();
                    const alreadyOnNovelChapters =
                        currentUrl.startsWith(novelBaseUrl) && !currentUrl.includes("/publish/");

                    if (alreadyOnNovelChapters) {
                        const btnVisible = await page.locator(selectors.newChapterBtn).first().isVisible().catch(() => false);
                        if (btnVisible) return;
                    }
                    await page.goto(novelUrl, {
                        waitUntil: "domcontentloaded",
                        timeout: DEFAULT_NAV_TIMEOUT_MS,
                    });
                },
                undefined,
                DEFAULT_NAV_TIMEOUT_MS
            );

            await runStep("Memastikan login", "Cek apakah diarahkan ke login", async () => {
                if (page.url().includes("login")) {
                    throw new Error("Login Expired: sesi Fizzo sudah kedaluwarsa.");
                }
            });

            await runStep(
                "Membuka halaman Tambah Bab",
                "Klik Tulis Bab Baru",
                async () => {
                    await dismissPopups(page);
                    const btn = page.locator(selectors.newChapterBtn).first();
                    await btn.waitFor({ state: "visible", timeout: 12_000 });
                    await btn.click({ timeout: 5_000 });
                },
                selectors.newChapterBtn,
                12_000
            );

            await runStep(
                "Membuka editor",
                "Tunggu editor muncul",
                async () => {
                    await page.waitForSelector(selectors.editorContent, { state: "visible", timeout: 12_000 });
                },
                selectors.editorContent,
                12_000
            );

            await runStep(
                "Menangani popups",
                "Cek dan tutup popup pengganggu secara instan",
                async () => {
                    await dismissPopups(page);
                },
                undefined,
                3_000
            );

            await runStep(
                "Mengisi nomor chapter",
                "Isi nomor chapter instan",
                async () => {
                    const attemptFill = async () => {
                    await dismissPopups(page);
                    const numStr = chapterNumber.toString();

                    // Tunggu minimal satu input visible (gagal cepat dalam 12s jika tidak ada)
                    const visibleInput = page.locator(`${selectors.chapterNumberInput}:visible`).first();
                    await visibleInput.waitFor({ state: "visible", timeout: 12_000 });

                    const filledValue = await page.evaluate((val) => {
                        const inputs = Array.from(document.querySelectorAll("input")) as HTMLInputElement[];
                        const visibleInputs = inputs.filter((ipt) => {
                            const type = (ipt.getAttribute("type") || "").toLowerCase();
                            if (["hidden", "checkbox", "radio", "file", "submit", "button"].includes(type)) {
                                return false;
                            }
                            const rect = ipt.getBoundingClientRect();
                            if (rect.width <= 0 || rect.height <= 0) return false;
                            const style = window.getComputedStyle(ipt);
                            return style.display !== "none" && style.visibility !== "hidden";
                        });

                        if (visibleInputs.length === 0) return "";

                        const target =
                            visibleInputs.find((ipt) => {
                                const meta = `${ipt.placeholder || ""} ${ipt.name || ""} ${ipt.id || ""}`;
                                return /nomor|bab|chapter|no|judul|title/i.test(meta);
                            }) || visibleInputs[0];

                        target.focus();
                        const nativeSetter = Object.getOwnPropertyDescriptor(
                            window.HTMLInputElement.prototype,
                            "value"
                        )?.set;
                        if (nativeSetter) {
                            nativeSetter.call(target, val);
                        } else {
                            target.value = val;
                        }
                        target.dispatchEvent(new Event("input", { bubbles: true }));
                        target.dispatchEvent(new Event("change", { bubbles: true }));
                        return target.value;
                    }, numStr);

                    if (filledValue !== numStr) {
                        await visibleInput.fill(numStr, { timeout: 5_000 });
                        const verified = await visibleInput.inputValue({ timeout: 3_000 });
                        if (verified !== numStr) {
                            throw new Error(
                                `Gagal mengisi nomor chapter: nilai input "${verified}" tidak cocok dengan "${numStr}".`
                            );
                        }
                    }
                    };

                    try {
                        await attemptFill();
                    } catch (firstErr: any) {
                        console.warn(
                            `[Fizzo] Isi nomor chapter gagal (${String(firstErr?.message || firstErr).split("\n")[0]}). Menutup popup lalu retry 1x...`
                        );
                        await logBlockingModals(page, "isi nomor chapter gagal");
                        await dismissPopups(page);
                        await attemptFill();
                    }
                },
                selectors.chapterNumberInput,
                12_000
            );

            await runStep(
                "Menempel isi chapter",
                "Paste instan ke editor",
                async () => {
                    const pasteOnce = async () => {
                        await dismissPopups(page);
                        await fastPasteContent(processedContent);
                        // Modal (mis. "pulihkan teks yang belum disimpan") bisa muncul tepat setelah paste
                        const dismissedAfter = await dismissPopups(page);
                        if (dismissedAfter) {
                            console.log("[Fizzo] Popup muncul setelah paste & sudah ditutup, menempel ulang isi bab...");
                            await fastPasteContent(processedContent);
                        }
                    };

                    try {
                        await pasteOnce();
                    } catch (pasteErr: any) {
                        console.warn(
                            `[Fizzo] Tempel isi chapter gagal (${String(pasteErr?.message || pasteErr).split("\n")[0]}). Menutup popup lalu retry 1x...`
                        );
                        await logBlockingModals(page, "tempel isi chapter gagal");
                        await dismissPopups(page);
                        await pasteOnce();
                    }

                    let liveWordCount = await waitForLiveWordCount(600);
                    console.log(`[Fizzo] Real-time editor word count check: ${liveWordCount}`);

                    // Counter Fizzo bisa beda dari hitungan kita -> tambah kata (maks 3x) sampai >= 1000
                    for (let padRound = 1; padRound <= 3 && liveWordCount > 0 && liveWordCount < MIN_CHAPTER_WORDS; padRound++) {
                        const deficit = MIN_CHAPTER_WORDS - liveWordCount;
                        const target = countWords(processedContent) + deficit + WORD_COUNT_MARGIN * padRound;
                        const padded = padToWordCount(processedContent, target);
                        processedContent = padded.text;
                        console.log(
                            `[Fizzo] Chapter ${chapterNumber}: counter editor ${liveWordCount} < ${MIN_CHAPTER_WORDS}, padded +${padded.added} words (ronde ${padRound})`
                        );
                        await fastPasteContent(processedContent);
                        liveWordCount = await waitForLiveWordCount(600);
                        console.log(`[Fizzo] Real-time editor word count setelah padding: ${liveWordCount}`);
                    }
                },
                selectors.editorContent,
                15_000
            );

            if (mode === "Scheduled Publish" && publishDate) {
                await runStep(
                    "Klik Menerbitkan",
                    "Klik tombol menerbitkan (anti-blokir popup)",
                    async () => {
                        await dismissPopups(page);

                        let targetBtn = page.getByRole("button", { name: /Menerbitkan/i }).first();
                        if ((await targetBtn.count()) === 0) {
                            targetBtn = page.locator(selectors.publishBtn).first();
                        }
                        if ((await targetBtn.count()) === 0) {
                            targetBtn = page.getByText("Menerbitkan").first();
                        }

                        try {
                            await targetBtn.waitFor({ state: "attached", timeout: 10_000 });

                            const nodeName = await targetBtn.evaluate((el) => el.nodeName).catch(() => "UNKNOWN");
                            if (nodeName !== "BUTTON") {
                                const ancestorBtn = targetBtn.locator("xpath=ancestor::button[1]").first();
                                if ((await ancestorBtn.count()) > 0) {
                                    targetBtn = ancestorBtn;
                                }
                            }

                            await targetBtn.waitFor({ state: "visible", timeout: 10_000 });

                            const waitUntilPublishBtnReady = async () => {
                                const maxChecks = 60; // max 6s
                                for (let i = 0; i < maxChecks; i++) {
                                    const isReady = await targetBtn
                                        .evaluate((el) => {
                                            const isAriaDisabled = el.getAttribute("aria-disabled") === "true";
                                            const isDisabled = (el as HTMLButtonElement).disabled;
                                            const hasDisabledClass =
                                                typeof el.className === "string" &&
                                                (el.className.includes("disabled") || el.className.includes("loading"));
                                            return !isAriaDisabled && !isDisabled && !hasDisabledClass;
                                        })
                                        .catch(() => false);

                                    if (isReady) return;
                                    await page.waitForTimeout(100);
                                }
                                throw new Error(
                                    "Timeout: Tombol Menerbitkan masih disabled/loading (autosave mungkin belum selesai)."
                                );
                            };

                            await waitUntilPublishBtnReady();

                            // Retry maksimal 4x jika terhalang popup terlambat (.arco-modal-wrapper "Fitur Baru")
                            const maxClickAttempts = 4;
                            let lastClickErr: any = null;

                            for (let attempt = 1; attempt <= maxClickAttempts; attempt++) {
                                // Tutup popup + pastikan benar-benar tidak ada wrapper modal yang visible
                                // (di sini modal APA PUN adalah penghalang, jadi modal penjadwalan tidak dilindungi)
                                await dismissPopups(page, { protectScheduling: false });
                                const stillBlocking = await getVisibleModalWrappers(page);
                                if (stillBlocking.length > 0) {
                                    await logBlockingModals(page, `sebelum klik Menerbitkan (percobaan ${attempt})`);
                                    lastClickErr = new Error(
                                        `Modal masih menghalangi sebelum klik Menerbitkan (percobaan ${attempt}).`
                                    );
                                    await page.waitForTimeout(300);
                                    continue;
                                }

                                try {
                                    await targetBtn.click({ timeout: 3_500 });
                                    lastClickErr = null;
                                    break;
                                } catch (clickErr: any) {
                                    lastClickErr = clickErr;
                                    const errMsg = String(clickErr?.message || "");
                                    const isIntercepted =
                                        errMsg.includes("intercepts pointer events") ||
                                        errMsg.includes("arco-modal-wrapper") ||
                                        errMsg.includes("Timeout");

                                    if (isIntercepted && attempt < maxClickAttempts) {
                                        console.log(
                                            `[Fizzo] Klik Menerbitkan terhalang (percobaan ${attempt}/${maxClickAttempts}). Mencatat isi modal, menutup popup, lalu coba lagi...`
                                        );
                                        await logBlockingModals(page, `klik Menerbitkan gagal (percobaan ${attempt})`);
                                        await dismissPopups(page, { protectScheduling: false });
                                        await page.waitForTimeout(300);
                                        await waitUntilPublishBtnReady();
                                        continue;
                                    }
                                    if (isIntercepted) {
                                        await logBlockingModals(page, `klik Menerbitkan gagal final (percobaan ${attempt})`);
                                    }
                                    throw clickErr;
                                }
                            }

                            if (lastClickErr) {
                                throw lastClickErr;
                            }
                        } catch (e: any) {
                            const isPresent = (await targetBtn.count().catch(() => 0)) > 0;
                            const tag = isPresent ? await targetBtn.evaluate((el) => el.tagName).catch(() => "N/A") : "N/A";
                            const outerHTML = isPresent
                                ? await targetBtn.evaluate((el) => el.outerHTML).catch(() => "N/A")
                                : "N/A";
                            const box = isPresent ? await targetBtn.boundingBox().catch(() => null) : null;

                            throw new Error(
                                `Gagal klik tombol Menerbitkan.\nReason: ${e.message}\n- Tag: ${tag}\n- OuterHTML: ${outerHTML}\n- Bounding Box: ${JSON.stringify(box)}`
                            );
                        }
                    },
                    selectors.publishBtn,
                    15_000
                );

                const year = publishDate.getFullYear();
                const month = String(publishDate.getMonth() + 1).padStart(2, "0");
                const day = String(publishDate.getDate()).padStart(2, "0");
                const hours = String(publishDate.getHours()).padStart(2, "0");
                const minutes = String(publishDate.getMinutes()).padStart(2, "0");

                const getDateInput = async (activeModal: Locator) => {
                    const pickerInputs = activeModal.locator(selectors.pickerInput);
                    if ((await pickerInputs.count()) >= 2) {
                        return pickerInputs.nth(0);
                    }
                    return activeModal.locator(selectors.dateInputFallback).first();
                };

                const getTimeInput = async (activeModal: Locator) => {
                    const pickerInputs = activeModal.locator(selectors.pickerInput);
                    if ((await pickerInputs.count()) >= 2) {
                        return pickerInputs.nth(1);
                    }
                    return activeModal.locator(selectors.timeInputFallback).first();
                };

                await runStep(
                    "Tunggu dialog Bab Terbit",
                    "Tunggu dialog muncul & pilih Nanti",
                    async () => {
                        let activeModal: Locator | null = null;
                        // Tunggu singkat (2s) dulu; jika dialog tak muncul, cek apakah counter kata < 1000
                        for (let i = 0; i < 20; i++) {
                            activeModal = await this.getVisibleSchedulingModal();
                            if (activeModal) break;
                            await page.waitForTimeout(100);
                        }

                        if (!activeModal) {
                            const live = await waitForLiveWordCount(500);
                            if (live > 0 && live < MIN_CHAPTER_WORDS) {
                                const padded = padToWordCount(
                                    processedContent,
                                    countWords(processedContent) + (MIN_CHAPTER_WORDS - live) + WORD_COUNT_MARGIN
                                );
                                processedContent = padded.text;
                                console.log(
                                    `[Fizzo] Chapter ${chapterNumber}: dialog Bab Terbit tidak muncul & counter ${live} < ${MIN_CHAPTER_WORDS}; padded +${padded.added} words, klik Menerbitkan ulang 1x`
                                );
                                await dismissPopups(page);
                                await fastPasteContent(processedContent);
                                await waitForLiveWordCount(600);
                                await dismissPopups(page);
                                await page.getByRole("button", { name: /Menerbitkan/i }).first().click({ timeout: 3_500 });
                            }
                        }

                        for (let i = 0; i < 60 && !activeModal; i++) {
                            activeModal = await this.getVisibleSchedulingModal();
                            if (activeModal) break;
                            await page.waitForTimeout(100);
                        }

                        if (!activeModal) {
                            throw new Error("Timeout: Dialog 'Bab Terbit' tidak muncul dalam 8 detik.");
                        }

                        const radioNanti = activeModal.locator(selectors.scheduledRadioNanti).first();
                        await radioNanti.waitFor({ state: "visible", timeout: 5_000 });

                        const isAlreadySelected = await radioNanti
                            .evaluate((el) => {
                                const input = el.querySelector('input[type="radio"]') as HTMLInputElement | null;
                                if (input) return input.checked;
                                return el.classList.contains("arco-radio-checked");
                            })
                            .catch(() => false);

                        if (!isAlreadySelected) {
                            await radioNanti.click({ timeout: 5_000 });

                            const dateInput = await getDateInput(activeModal);
                            const timeInput = await getTimeInput(activeModal);
                            let isFieldActive = false;
                            for (let i = 0; i < 40; i++) {
                                const dateDisabled = await dateInput.isDisabled({ timeout: 500 }).catch(() => true);
                                const timeDisabled = await timeInput.isDisabled({ timeout: 500 }).catch(() => true);
                                if (!dateDisabled && !timeDisabled) {
                                    isFieldActive = true;
                                    break;
                                }
                                await page.waitForTimeout(100);
                            }
                            if (!isFieldActive) {
                                throw new Error("Timeout: Field tanggal/waktu tetap disabled setelah klik 'Nanti'.");
                            }
                        }
                    },
                    selectors.modal,
                    10_000
                );

                await runStep(
                    "Mengisi jam",
                    "Isi jam rilis",
                    async () => {
                        const activeModal = await this.getVisibleSchedulingModal();
                        if (!activeModal) throw new Error("Modal 'Bab Terbit' tidak ditemukan saat mengisi jam.");

                        const timeInput = await getTimeInput(activeModal);
                        await timeInput.fill(`${hours}:${minutes}`, { timeout: 5_000 });
                        await timeInput.press("Enter", { timeout: 3_000 });
                    },
                    selectors.pickerInput,
                    8_000
                );

                await runStep(
                    "Mengisi tanggal",
                    "Isi tanggal rilis",
                    async () => {
                        const activeModal = await this.getVisibleSchedulingModal();
                        if (!activeModal) throw new Error("Modal 'Bab Terbit' tidak ditemukan saat mengisi tanggal.");

                        const expectedDate = `${year}-${month}-${day}`;
                        const expectedTime = `${hours}:${minutes}`;
                        const dateInput = await getDateInput(activeModal);
                        const timeInput = await getTimeInput(activeModal);

                        await dateInput.fill(expectedDate, { timeout: 5_000 });
                        await dateInput.press("Enter", { timeout: 3_000 });

                        let valueCorrect = false;
                        for (let i = 0; i < 10; i++) {
                            const dateVal = await dateInput.inputValue({ timeout: 1_000 }).catch(() => "");
                            const timeVal = await timeInput.inputValue({ timeout: 1_000 }).catch(() => "");
                            if (dateVal.includes(expectedDate) && timeVal.includes(expectedTime)) {
                                valueCorrect = true;
                                break;
                            }
                            if (!dateVal.includes(expectedDate)) {
                                await dateInput.fill(expectedDate, { timeout: 3_000 });
                                await dateInput.press("Enter", { timeout: 2_000 });
                            }
                            if (!timeVal.includes(expectedTime)) {
                                await timeInput.fill(expectedTime, { timeout: 3_000 });
                                await timeInput.press("Enter", { timeout: 2_000 });
                            }
                            await page.waitForTimeout(100);
                        }
                        if (!valueCorrect) {
                            console.warn("[Fizzo] Peringatan: Nilai tanggal/waktu belum cocok 100% di UI.");
                        }
                    },
                    selectors.pickerInput,
                    10_000
                );

                await runStep(
                    "Konfirmasi Publish",
                    "Klik Konfirmasi & tunggu respon",
                    async () => {
                        const activeModal = await this.getVisibleSchedulingModal();
                        if (!activeModal) throw new Error("Modal 'Bab Terbit' tidak ditemukan saat Konfirmasi Publish.");

                        const confirmBtn = activeModal.locator(selectors.confirmBtn).first();
                        const responsePromise = page
                            .waitForResponse(
                                (res) => {
                                    const req = res.request();
                                    return (
                                        req.method() === "POST" &&
                                        res.status() >= 200 &&
                                        res.status() < 400 &&
                                        /publish|article|chapter|item|save/i.test(res.url())
                                    );
                                },
                                { timeout: 5_000 }
                            )
                            .catch(() => null);

                        await confirmBtn.click({ timeout: 5_000 });
                        await Promise.race([
                            responsePromise,
                            activeModal.waitFor({ state: "hidden", timeout: 3_000 }).catch(() => null),
                            page.waitForURL((u) => !u.pathname.includes("/publish/"), { timeout: 3_000 }).catch(() => null),
                        ]);
                    },
                    selectors.confirmBtn,
                    10_000
                );

                await runStep(
                    "Verifikasi",
                    "Pastikan dialog tertutup",
                    async () => {
                        const modal = page.locator(`${selectors.modal}:visible`).first();
                        if ((await modal.count().catch(() => 0)) > 0) {
                            await modal.waitFor({ state: "hidden", timeout: 1_500 }).catch(() => {});
                        }
                    },
                    selectors.modal,
                    3_000
                );
            } else {
                await runStep(
                    "Simpan Draft",
                    "Klik Menyimpan naskah & tunggu respon",
                    async () => {
                        await dismissPopups(page);
                        const draftBtn = page.locator(selectors.draftBtn).first();
                        await draftBtn.waitFor({ state: "visible", timeout: 10_000 });

                        const responsePromise = page
                            .waitForResponse(
                                (res) => {
                                    const req = res.request();
                                    return (
                                        req.method() === "POST" &&
                                        res.status() >= 200 &&
                                        res.status() < 400 &&
                                        /draft|save|article|chapter|item/i.test(res.url())
                                    );
                                },
                                { timeout: 4_000 }
                            )
                            .catch(() => null);

                        await draftBtn.click({ timeout: 5_000 });
                        await Promise.race([responsePromise, page.waitForTimeout(1_000)]);
                    },
                    selectors.draftBtn,
                    10_000
                );
            }

            if (tracingStarted && this.context) {
                await this.context.tracing.stop().catch(() => {});
                tracingStarted = false;
            }
            console.log(
                `[Fizzo] Chapter ${chapterNumber} selesai dalam ${((Date.now() - uploadStart) / 1000).toFixed(2)}s`
            );
            return true;
        } catch (errInfo: any) {
            console.error("[Fizzo] Upload failed at step:", errInfo?.stepName || "unknown", errInfo?.error?.message || errInfo);
            await generateErrorReport(errInfo);
            if (!this.browser || !this.browser.isConnected() || !this.page || this.page.isClosed()) {
                await this.close();
            }
            return false;
        } finally {
            if (!reuseBrowser) {
                await this.close();
            }
        }
    }
}
