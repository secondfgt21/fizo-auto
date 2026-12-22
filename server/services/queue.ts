import type DatabaseType from "better-sqlite3";
import Database from "better-sqlite3";
import path from "path";
import fs from "fs";
import type { FizzoService } from "./fizzo";
import { globalDebugState, resetDebugState } from "./debug";

export class UploadQueue {
    private db: DatabaseType.Database | null = null;
    private fizzo: FizzoService | null = null;
    private isRunning = false;
    private currentNovelId: number | null = null;
    private chaptersSinceRestart = 0;
    private readonly RESTART_EVERY_CHAPTERS = 35;
    private signalHandlersRegistered = false;

    constructor() {
        this.registerShutdownHooks();
    }

    private registerShutdownHooks() {
        if (this.signalHandlersRegistered) return;
        this.signalHandlersRegistered = true;

        const cleanup = () => {
            this.isRunning = false;
            this.closeBrowserSafely().catch(() => {});
        };

        process.once("SIGTERM", cleanup);
        process.once("SIGINT", cleanup);
    }

    private getDb(): DatabaseType.Database | null {
        if (this.db) return this.db;
        try {
            const storageDir = path.join(process.cwd(), "storage");
            if (!fs.existsSync(storageDir)) {
                fs.mkdirSync(storageDir, { recursive: true });
            }
            const dbPath = path.join(storageDir, "database.sqlite");
            this.db = new Database(dbPath);
            return this.db;
        } catch (err) {
            console.error("[UploadQueue] Failed to open database:", err);
            return null;
        }
    }

    private async getFizzo(): Promise<FizzoService> {
        if (!this.fizzo) {
            const { FizzoService } = await import("./fizzo");
            this.fizzo = new FizzoService();
        }
        return this.fizzo;
    }

    private async closeBrowserSafely() {
        if (this.fizzo) {
            await this.fizzo.close().catch(() => {});
        }
        this.chaptersSinceRestart = 0;
    }

    log(novelId: number, message: string, status: string = "info") {
        try {
            const db = this.getDb();
            if (db) {
                db.prepare("INSERT INTO logs (novel_id, message, status) VALUES (?, ?, ?)").run(
                    novelId,
                    message,
                    status
                );
                db.prepare("UPDATE novels SET current_action = ? WHERE id = ?").run(message, novelId);
            }
        } catch (err) {
            console.error("[UploadQueue] Failed to write log:", err);
        }
        console.log(`[Novel ${novelId}] [${status}] ${message}`);
    }

    async start() {
        if (this.isRunning) return;
        this.isRunning = true;
        this.processQueue().catch(async (err) => {
            console.error("[UploadQueue] Queue loop error:", err);
            this.isRunning = false;
            await this.closeBrowserSafely();
        });
    }

    async stop() {
        this.isRunning = false;
        await this.closeBrowserSafely();
    }

    private async processQueue() {
        try {
            while (this.isRunning) {
                const db = this.getDb();
                if (!db) {
                    console.error("[UploadQueue] Database unavailable, pausing queue.");
                    this.isRunning = false;
                    break;
                }

                let novel: any = null;
                try {
                    novel = db
                        .prepare("SELECT * FROM novels WHERE status = 'uploading' ORDER BY id ASC LIMIT 1")
                        .get() as any;
                } catch (err) {
                    console.error("[UploadQueue] Failed to query novels:", err);
                    await new Promise((r) => setTimeout(r, 2000));
                    continue;
                }

                if (!novel) {
                    // Antrean selesai atau semua novel di-pause -> tutup browser untuk mengosongkan RAM
                    if (!globalDebugState.error) {
                        resetDebugState();
                    }
                    await this.closeBrowserSafely();
                    this.isRunning = false;
                    break;
                }
                this.currentNovelId = novel.id;

                try {
                    const novelDir = path.join(process.cwd(), "storage", "novels", novel.name);
                    if (!fs.existsSync(novelDir)) {
                        this.log(novel.id, `Folder novel tidak ditemukan: ${novel.name}`, "error");
                        db.prepare("UPDATE novels SET status = 'error' WHERE id = ?").run(novel.id);
                        continue;
                    }

                    const files = fs.readdirSync(novelDir).filter((f) => /^chapter_\d+\.txt$/i.test(f));
                    const parsedFiles = files
                        .map((f) => {
                            const num = parseInt(f.match(/^chapter_(\d+)\.txt$/i)![1], 10);
                            return { name: f, number: num };
                        })
                        .sort((a, b) => a.number - b.number);

                    if (parsedFiles.length === 0) {
                        this.log(novel.id, `Tidak ada file chapter di folder: ${novel.name}`, "error");
                        db.prepare("UPDATE novels SET status = 'error' WHERE id = ?").run(novel.id);
                        continue;
                    }

                    let nextFileIndex = 0;
                    if (novel.resume_point > 0) {
                        nextFileIndex = parsedFiles.findIndex((f) => f.number > novel.resume_point);
                    } else if (novel.start_chapter > 0) {
                        nextFileIndex = parsedFiles.findIndex((f) => f.number >= novel.start_chapter);
                    }

                    if (nextFileIndex === -1 || nextFileIndex >= parsedFiles.length) {
                        db.prepare("UPDATE novels SET status = 'completed' WHERE id = ?").run(novel.id);
                        this.log(novel.id, `Upload selesai untuk Novel ${novel.name}`, "success");
                        continue;
                    }

                    const nextFile = parsedFiles[nextFileIndex];

                    let publishDate: Date | undefined = undefined;
                    if (
                        novel.mode === "Scheduled" &&
                        novel.start_date &&
                        novel.publish_time &&
                        novel.chapters_per_day > 0
                    ) {
                        const firstIndexToUpload =
                            novel.start_chapter > 0
                                ? parsedFiles.findIndex((f) => f.number >= novel.start_chapter)
                                : 0;
                        const relativeIndex = nextFileIndex - Math.max(0, firstIndexToUpload);
                        const start = new Date(novel.start_date);
                        const daysToAdd = Math.floor(Math.max(0, relativeIndex) / novel.chapters_per_day);
                        start.setDate(start.getDate() + daysToAdd);

                        const year = start.getFullYear();
                        const month = String(start.getMonth() + 1).padStart(2, "0");
                        const day = String(start.getDate()).padStart(2, "0");
                        const scheduleDateStr = `${year}-${month}-${day}T${novel.publish_time}:00`;

                        publishDate = new Date(scheduleDateStr);
                    }

                    this.log(novel.id, `Memulai upload: ${nextFile.name}`, "processing");

                    const chapFile = path.join(novelDir, nextFile.name);
                    const chapContent = fs.readFileSync(chapFile, "utf-8");
                    const chapLines = chapContent.split("\n");

                    let chapTitle = chapLines[0].trim();
                    const chapBody = chapContent.trim();
                    if (chapTitle.length === 0) {
                        chapTitle = nextFile.name.replace(".txt", "");
                    }

                    globalDebugState.novelId = novel.id;
                    globalDebugState.novelName = novel.name;
                    globalDebugState.chapterName = nextFile.name;

                    const fizzo = await this.getFizzo();

                    // Restart browser berkala setiap 35 bab untuk mencegah OOM
                    if (this.chaptersSinceRestart >= this.RESTART_EVERY_CHAPTERS) {
                        this.log(
                            novel.id,
                            `Restart browser berkala (${this.RESTART_EVERY_CHAPTERS} bab) untuk mengosongkan RAM...`,
                            "info"
                        );
                        await fizzo.restartBrowser(true);
                        this.chaptersSinceRestart = 0;
                    }

                    if (!this.isRunning) break;

                    const modeStr = novel.mode === "Scheduled" ? "Scheduled Publish" : "Draft";
                    const success = await fizzo.uploadChapter(
                        novel.novel_url,
                        nextFile.number,
                        chapTitle,
                        chapBody,
                        modeStr,
                        publishDate,
                        { reuseBrowser: true }
                    );

                    if (success) {
                        this.chaptersSinceRestart++;
                        this.log(novel.id, `Berhasil: ${nextFile.name}`, "success");
                        db.prepare(
                            "UPDATE novels SET uploaded_chapters = uploaded_chapters + 1, session_chapters = session_chapters + 1, resume_point = ?, last_error_message = NULL, last_error_screenshot = NULL, last_error_html = NULL WHERE id = ?"
                        ).run(nextFile.number, novel.id);
                    } else if (!this.isRunning) {
                        this.log(novel.id, `Upload dijeda pada: ${nextFile.name}`, "info");
                    } else {
                        this.log(novel.id, `Gagal diupload: ${nextFile.name}. Cek Dashboard / Log Detail.`, "error");
                        db.prepare(
                            "UPDATE novels SET status = 'error', last_error_message = ?, last_error_screenshot = ?, last_error_html = ? WHERE id = ?"
                        ).run(
                            globalDebugState.error?.message ||
                                `Gagal diupload pada langkah ${globalDebugState.currentStepName || "tidak diketahui"}: ${globalDebugState.currentAction || "tidak ada deskripsi"}`,
                            globalDebugState.errorScreenshotUrl,
                            globalDebugState.errorHtmlUrl,
                            novel.id
                        );
                        // Tutup total browser saat gagal agar run berikutnya bersih & hemat RAM
                        await this.closeBrowserSafely();
                    }
                } catch (err: any) {
                    if (!this.isRunning) {
                        this.log(novel.id, `Upload dijeda.`, "info");
                    } else {
                        this.log(novel.id, `Error kritis: ${err.message}`, "error");
                        try {
                            db.prepare(
                                "UPDATE novels SET status = 'error', last_error_message = ?, last_error_screenshot = ?, last_error_html = ? WHERE id = ?"
                            ).run(
                                err.message || "Error kritis selama proses upload",
                                globalDebugState.errorScreenshotUrl,
                                globalDebugState.errorHtmlUrl,
                                novel.id
                            );
                        } catch {}
                        await this.closeBrowserSafely();
                    }
                }

                // Jeda sequential singkat (~1.0s - 1.2s) antar bab agar urutan rapi & aman dari rate-limit
                if (this.isRunning) {
                    const delay = 1000 + Math.floor(Math.random() * 200);
                    await new Promise((r) => setTimeout(r, delay));
                }
            }
        } finally {
            await this.closeBrowserSafely();
            this.isRunning = false;
        }
    }
}

export const queueManager = new UploadQueue();
