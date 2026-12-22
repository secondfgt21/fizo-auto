process.env.TZ = "Asia/Jakarta";
import express from "express";
import path from "path";
import multer from "multer";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import cors from "cors";
import { NovelParser } from "./server/services/parser";
import { globalDebugState } from "./server/services/debug";

// Keep server alive on unexpected async errors from automation services
process.on("unhandledRejection", (reason) => {
    console.error("[Server] Unhandled promise rejection:", reason);
});
process.on("uncaughtException", (err) => {
    console.error("[Server] Uncaught exception:", err);
});

async function loadQueueManager() {
    const { queueManager } = await import("./server/services/queue");
    return queueManager;
}

async function loadFizzoService() {
    const { FizzoService } = await import("./server/services/fizzo");
    return FizzoService;
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(cors());
app.use(express.json());

// Setup storage directories safely
const STORAGE_DIR = path.join(process.cwd(), "storage");
const NOVELS_DIR = path.join(STORAGE_DIR, "novels");
const COOKIES_DIR = path.join(STORAGE_DIR, "cookies");
const LOGS_DIR = path.join(STORAGE_DIR, "logs");
const UPLOADS_DIR = path.join(process.cwd(), "uploads");

try {
    [STORAGE_DIR, NOVELS_DIR, COOKIES_DIR, LOGS_DIR, UPLOADS_DIR].forEach((dir) => {
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
    });
} catch (e) {
    console.error("[Server] Failed to initialize storage directories:", e);
}

// Setup multer
const upload = multer({ dest: UPLOADS_DIR });

// Setup SQLite Database safely
let db: Database.Database | null = null;

function initDatabase() {
    try {
        if (!fs.existsSync(STORAGE_DIR)) {
            fs.mkdirSync(STORAGE_DIR, { recursive: true });
        }
        const instance = new Database(path.join(STORAGE_DIR, "database.sqlite"));

        // Initialize schema
        instance.exec(`
          CREATE TABLE IF NOT EXISTS novels (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book_id TEXT,
            name TEXT NOT NULL,
            novel_url TEXT,
            total_chapters INTEGER DEFAULT 0,
            uploaded_chapters INTEGER DEFAULT 0,
            word_count INTEGER DEFAULT 0,
            start_chapter INTEGER,
            chapters_per_day INTEGER,
            publish_time TEXT,
            start_date TEXT,
            mode TEXT,
            status TEXT DEFAULT 'idle',
            resume_point INTEGER DEFAULT 0,
            current_action TEXT DEFAULT '',
            last_error_message TEXT,
            last_error_screenshot TEXT,
            last_error_html TEXT,
            upload_started_at TEXT,
            session_chapters INTEGER DEFAULT 0
          );

          CREATE TABLE IF NOT EXISTS logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            novel_id INTEGER,
            message TEXT NOT NULL,
            status TEXT,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(novel_id) REFERENCES novels(id)
          );
        `);

        // Run migrations for existing databases
        const migrations = [
            "ALTER TABLE novels ADD COLUMN last_error_message TEXT;",
            "ALTER TABLE novels ADD COLUMN last_error_screenshot TEXT;",
            "ALTER TABLE novels ADD COLUMN last_error_html TEXT;",
            "ALTER TABLE novels ADD COLUMN upload_started_at TEXT;",
            "ALTER TABLE novels ADD COLUMN session_chapters INTEGER DEFAULT 0;"
        ];
        for (const sql of migrations) {
            try {
                instance.exec(sql);
            } catch {}
        }

        db = instance;
    } catch (e) {
        console.error("[Server] Failed to initialize SQLite database:", e);
        db = null;
    }
}

function getDb(): Database.Database {
    if (!db) {
        initDatabase();
    }
    if (!db) {
        throw new Error("Database tidak tersedia.");
    }
    return db;
}

initDatabase();

// API Routes
app.get("/api/health", (req, res) => res.json({ status: "ok", dbReady: Boolean(db) }));

app.get("/api/novels", (req, res) => {
    try {
        const novels = getDb().prepare("SELECT * FROM novels").all();
        res.json(novels);
    } catch (e: any) {
        console.error("[API] /api/novels error:", e);
        res.status(500).json({ error: e.message });
    }
});

function extractBookId(url: string) {
    try {
        const urlObj = new URL(url);
        const bookIdParam = urlObj.searchParams.get('book_id');
        if (bookIdParam) return bookIdParam;
        const match = urlObj.pathname.match(/\/chapters\/(\d+)/);
        if (match) return match[1];
        return null;
    } catch {
        return null;
    }
}

app.post("/api/import/scan", upload.single("file"), (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: "No file uploaded" });
        if (!req.file.originalname.toLowerCase().endsWith(".zip")) {
            return res.status(400).json({ error: "Hanya file ZIP yang diperbolehkan" });
        }
        
        const result = NovelParser.scanZip(req.file.path, req.file.originalname);
        res.json(result);
    } catch (e: any) {
        res.status(500).json({ error: e.message });
    }
});

app.post("/api/import/confirm", (req, res) => {
    try {
        const { tempPath, name, total, novel_url, start_chapter, chapters_per_day, publish_time, start_date, mode } = req.body;
        
        if (!fs.existsSync(tempPath)) {
            return res.status(400).json({ error: "File ZIP tidak ditemukan. Silakan scan ulang." });
        }
        
        const book_id = extractBookId(novel_url);
        
        // Extract to storage/novels/<name>
        NovelParser.extractZip(tempPath, name);
        
        // Remove temp ZIP
        fs.unlinkSync(tempPath);
        
        // Count total words? Since user doesn't ask for word count in summary, we can just leave it as 0 or calculate it.
        // For simplicity, let's leave it as 0 or calculate from files.
        const novelDir = path.join(NOVELS_DIR, name);
        let wordCount = 0;
        const files = fs.readdirSync(novelDir).filter(f => f.endsWith('.txt'));
        for (const file of files) {
            const content = fs.readFileSync(path.join(novelDir, file), "utf-8");
            wordCount += content.split(/\s+/).filter(w => w.length > 0).length;
        }

        const stmt = getDb().prepare(`
            INSERT INTO novels (book_id, name, novel_url, total_chapters, word_count, start_chapter, chapters_per_day, publish_time, start_date, mode, status) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        
        const info = stmt.run(book_id, name, novel_url, total, wordCount, start_chapter, chapters_per_day, publish_time, start_date, mode, "idle");
        
        res.json({ success: true, id: info.lastInsertRowid });
    } catch(e: any) {
        res.status(500).json({ error: e.message });
    }
});

app.post("/api/queue/start", async (req, res) => {
    try {
        const { id } = req.body;
        const now = new Date().toISOString();
        getDb().prepare("UPDATE novels SET status = 'uploading', upload_started_at = ?, session_chapters = 0 WHERE id = ?").run(now, id);
        const queueManager = await loadQueueManager();
        queueManager.start();
        res.json({ success: true });
    } catch (e: any) {
        console.error("[API] /api/queue/start error:", e);
        res.status(500).json({ error: e.message });
    }
});

app.post("/api/queue/pause", async (req, res) => {
    try {
        const { id } = req.body;
        const database = getDb();
        database.prepare("UPDATE novels SET status = 'paused' WHERE id = ?").run(id);
        const remaining = database.prepare("SELECT COUNT(*) as count FROM novels WHERE status = 'uploading'").get() as { count: number };
        if (!remaining || remaining.count === 0) {
            const queueManager = await loadQueueManager();
            await queueManager.stop();
        }
        res.json({ success: true });
    } catch (e: any) {
        res.status(500).json({ error: e.message });
    }
});

app.get("/api/logs", (req, res) => {
    try {
        const { novel_id } = req.query;
        let logs;
        if (novel_id) {
            logs = getDb().prepare("SELECT * FROM logs WHERE novel_id = ? ORDER BY id DESC LIMIT 100").all(novel_id);
        } else {
            logs = getDb().prepare("SELECT * FROM logs ORDER BY id DESC LIMIT 100").all();
        }
        res.json(logs);
    } catch (e: any) {
        console.error("[API] /api/logs error:", e);
        res.status(500).json({ error: e.message });
    }
});

app.post("/api/fizzo/test", async (req, res) => {
    try {
        const { novel_url } = req.body;
        if (!novel_url) return res.status(400).json({ error: "Missing novel_url" });
        
        const FizzoService = await loadFizzoService();
        const fizzo = new FizzoService();
        const result = await fizzo.testConnection(novel_url);
        res.json(result);
    } catch(e: any) {
        res.status(500).json({ error: e.message });
    }
});

app.post("/api/fizzo/cookies", async (req, res) => {
    try {
        const { cookies } = req.body;
        if (!cookies) return res.status(400).json({ error: "Cookies are required" });
        
        const FizzoService = await loadFizzoService();
        FizzoService.saveRawCookies(cookies);
        
        const fizzo = new FizzoService();
        const isLoggedIn = await fizzo.checkLogin();
        
        if (!isLoggedIn) {
            return res.status(400).json({ error: "Cookies tidak valid atau sudah kedaluwarsa. Gagal terhubung ke Fizzo." });
        }
        
        res.json({ success: true });
    } catch(e: any) {
        res.status(500).json({ error: e.message });
    }
});

app.post("/api/novels/:id/config", (req, res) => {
    try {
        const { id } = req.params;
        const { start_chapter, chapters_per_day, publish_time, start_date, mode } = req.body;
        const database = getDb();
        
        const current = database.prepare("SELECT start_chapter FROM novels WHERE id = ?").get(id) as { start_chapter: number } | undefined;
        
        if (current && current.start_chapter !== start_chapter) {
            database.prepare(`
                UPDATE novels 
                SET start_chapter = ?, chapters_per_day = ?, publish_time = ?, start_date = ?, mode = ?, resume_point = 0, uploaded_chapters = 0
                WHERE id = ?
            `).run(start_chapter, chapters_per_day, publish_time, start_date, mode, id);
        } else {
            database.prepare(`
                UPDATE novels 
                SET start_chapter = ?, chapters_per_day = ?, publish_time = ?, start_date = ?, mode = ?
                WHERE id = ?
            `).run(start_chapter, chapters_per_day, publish_time, start_date, mode, id);
        }
        
        res.json({ success: true });
    } catch (e: any) {
        res.status(500).json({ error: e.message });
    }
});

app.delete("/api/novels/:id", (req, res) => {
    try {
        const { id } = req.params;
        const database = getDb();
        const novel = database.prepare("SELECT name FROM novels WHERE id = ?").get(id) as any;
        if (!novel) {
            return res.status(404).json({ error: "Novel tidak ditemukan" });
        }
        
        // Delete associated logs
        database.prepare("DELETE FROM logs WHERE novel_id = ?").run(id);
        
        // Delete novel record
        database.prepare("DELETE FROM novels WHERE id = ?").run(id);
        
        // Delete novel directory from STORAGE_DIR/novels
        const novelDir = path.join(NOVELS_DIR, novel.name);
        if (fs.existsSync(novelDir)) {
            fs.rmSync(novelDir, { recursive: true, force: true });
        }
        
        res.json({ success: true });
    } catch (e: any) {
        res.status(500).json({ error: e.message });
    }
});

// --- Debugging Endpoints ---
app.get("/api/debug", (req, res) => {
    res.json(globalDebugState);
});

app.post("/api/debug/mode", (req, res) => {
    const { isDeveloperMode } = req.body;
    if (typeof isDeveloperMode === 'boolean') {
        globalDebugState.isDeveloperMode = isDeveloperMode;
        res.json({ success: true, isDeveloperMode });
    } else {
        res.status(400).json({ error: "Invalid payload" });
    }
});

app.get("/api/debug/assets", (req, res) => {
    const assetPath = req.query.path as string;
    if (!assetPath) return res.status(400).json({ error: "Missing path" });
    // Secure it slightly
    if (!assetPath.startsWith(path.join(process.cwd(), "storage", "logs"))) {
        return res.status(403).json({ error: "Access denied" });
    }
    if (!fs.existsSync(assetPath)) {
        return res.status(404).json({ error: "Not found" });
    }
    res.sendFile(assetPath);
});

// Start Server
async function startServer() {
    if (process.env.NODE_ENV !== "production") {
        let viteMiddleware: any = null;
        let viteError: Error | null = null;

        const viteReady = createViteServer({
            server: { middlewareMode: true },
            appType: "spa",
        })
            .then((vite) => {
                viteMiddleware = vite.middlewares;
                console.log("[Server] Vite middleware ready");
            })
            .catch((err) => {
                viteError = err;
                console.error("[Server] Failed to initialize Vite middleware:", err);
            });

        app.use(async (req, res, next) => {
            if (req.path.startsWith("/api/")) {
                return next();
            }
            if (!viteMiddleware && !viteError) {
                await viteReady;
            }
            if (viteMiddleware) {
                return viteMiddleware(req, res, next);
            }
            next(viteError || new Error("Vite middleware failed to start"));
        });
    } else {
        const distPath = path.join(process.cwd(), "dist");
        app.use(express.static(distPath));
        app.get("*", (req, res) => {
            res.sendFile(path.join(distPath, "index.html"));
        });
    }

    app.listen(PORT, "0.0.0.0", () => {
        console.log(`Server running on http://0.0.0.0:${PORT}`);
    });
}

startServer().catch((err) => {
    console.error("[Server] Fatal startup error:", err);
});
