import AdmZip from "adm-zip";
import path from "path";
import fs from "fs";

export interface ScanResult {
    valid: boolean;
    name: string;
    total: number;
    first: number | null;
    last: number | null;
    errors: string[];
    tempPath: string; // the path to the original zip file
}

function parseChapterNumber(filename: string): number | null {
    const nameWithoutExt = filename.replace(/\.txt$/i, "");
    
    // Pattern 1: just digits, e.g., "1.txt" or "0001.txt"
    if (/^\d+$/.test(nameWithoutExt)) {
        return parseInt(nameWithoutExt, 10);
    }
    
    // Pattern 2: chapter_1, chapter-1, chapter 1, bab 1, bab_1 etc.
    const matchChapter = nameWithoutExt.match(/^(?:chapter|bab)[_\s-]*(\d+)$/i);
    if (matchChapter) {
        return parseInt(matchChapter[1], 10);
    }
    
    // Pattern 3: any digits at the end
    const matchAny = nameWithoutExt.match(/(?:^|\D)(\d+)$/);
    if (matchAny) {
        return parseInt(matchAny[1], 10);
    }
    
    return null;
}

export class NovelParser {
    static scanZip(zipPath: string, originalFilename: string): ScanResult {
        const zip = new AdmZip(zipPath);
        const entries = zip.getEntries();
        const errors: string[] = [];
        
        const name = originalFilename.replace(/\.zip$/i, "");
        const chapterNumbers: number[] = [];
        
        for (const entry of entries) {
            if (entry.isDirectory) continue;
            
            const filename = path.basename(entry.entryName);
            
            // Skip macOS system/hidden files or metadata
            if (entry.entryName.includes("__MACOSX") || filename.startsWith("._") || filename.startsWith(".")) {
                continue;
            }
            
            if (!filename.toLowerCase().endsWith(".txt")) {
                errors.push(`File tidak valid: ${filename} (Harus .txt)`);
                continue;
            }
            
            const num = parseChapterNumber(filename);
            if (num === null || isNaN(num)) {
                errors.push(`Format nama file salah: ${filename} (Harus memiliki nomor chapter, contoh: "chapter_0001.txt" atau "1.txt")`);
                continue;
            }
            
            chapterNumbers.push(num);
            
            // Empty file check
            if (entry.header.size === 0) {
                errors.push(`File kosong: ${filename}`);
            }
        }
        
        if (chapterNumbers.length === 0) {
            errors.push("Tidak ada file chapter ditemukan di dalam ZIP.");
        }
        
        // Check duplicates and missing
        chapterNumbers.sort((a, b) => a - b);
        let first = null;
        let last = null;
        
        if (chapterNumbers.length > 0) {
            first = chapterNumbers[0];
            last = chapterNumbers[chapterNumbers.length - 1];
            
            for (let i = 0; i < chapterNumbers.length - 1; i++) {
                if (chapterNumbers[i] === chapterNumbers[i+1]) {
                    errors.push(`Chapter duplikat: chapter_${String(chapterNumbers[i]).padStart(4, '0')}.txt`);
                }
            }
            
            // Unique chapters for sequence check
            const uniqueChapters = [...new Set(chapterNumbers)];
            for (let i = 0; i < uniqueChapters.length - 1; i++) {
                if (uniqueChapters[i+1] - uniqueChapters[i] > 1) {
                    errors.push(`Chapter hilang antara ${uniqueChapters[i]} dan ${uniqueChapters[i+1]}`);
                }
            }
        }
        
        return {
            valid: errors.length === 0,
            name,
            total: chapterNumbers.length,
            first,
            last,
            errors,
            tempPath: zipPath
        };
    }
    
    static extractZip(zipPath: string, novelName: string): string {
        const zip = new AdmZip(zipPath);
        const targetDir = path.join(process.cwd(), "storage", "novels", novelName);
        
        if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
        }
        
        // Clear old directory files to prevent conflict or leftover files when re-uploading
        if (fs.existsSync(targetDir)) {
            try {
                const existingFiles = fs.readdirSync(targetDir);
                for (const f of existingFiles) {
                    fs.unlinkSync(path.join(targetDir, f));
                }
            } catch (e) {}
        }
        
        // Extract flat, ignoring any subdirectories inside zip
        const entries = zip.getEntries();
        for (const entry of entries) {
            if (entry.isDirectory) continue;
            const filename = path.basename(entry.entryName);
            
            // Skip macOS system/hidden files or metadata
            if (entry.entryName.includes("__MACOSX") || filename.startsWith("._") || filename.startsWith(".")) {
                continue;
            }
            
            if (filename.toLowerCase().endsWith(".txt")) {
                const num = parseChapterNumber(filename);
                if (num !== null && !isNaN(num)) {
                    const standardizedFilename = `chapter_${String(num).padStart(4, '0')}.txt`;
                    const content = entry.getData();
                    fs.writeFileSync(path.join(targetDir, standardizedFilename), content);
                }
            }
        }
        
        return targetDir;
    }
}
