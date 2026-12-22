import React, { useState } from "react";
import { api } from "../lib/api";
import { UploadCloud, CheckCircle2, Link as LinkIcon, AlertCircle, XCircle } from "lucide-react";
import { useNavigate } from "react-router-dom";

export default function ImportNovel() {
    const [file, setFile] = useState<File | null>(null);
    const [novelUrl, setNovelUrl] = useState("");
    
    // Scan results
    const [scanning, setScanning] = useState(false);
    const [scanResult, setScanResult] = useState<any>(null);
    
    // Configuration
    const [chaptersPerDay, setChaptersPerDay] = useState(3);
    const [publishTime, setPublishTime] = useState("08:00");
    const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
    
    const [importing, setImporting] = useState(false);
    const [success, setSuccess] = useState(false);
    const navigate = useNavigate();

    const handleFileSelect = async (f: File) => {
        if (!f.name.toLowerCase().endsWith(".zip")) {
            alert("Hanya file ZIP yang diperbolehkan.");
            return;
        }
        setFile(f);
        setScanning(true);
        setScanResult(null);
        
        try {
            const result = await api.scanZip(f);
            setScanResult(result);
        } catch (e: any) {
            alert(e.message);
            setFile(null);
        }
        setScanning(false);
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            handleFileSelect(e.dataTransfer.files[0]);
        }
    };

    const handleUpload = async () => {
        if (!scanResult || !scanResult.valid || !novelUrl) return;
        setImporting(true);
        try {
            await api.confirmImport({
                tempPath: scanResult.tempPath,
                name: scanResult.name,
                total: scanResult.total,
                novel_url: novelUrl,
                start_chapter: scanResult.first,
                chapters_per_day: chaptersPerDay,
                publish_time: publishTime,
                start_date: startDate,
                mode: 'Scheduled'
            });
            setSuccess(true);
            setTimeout(() => navigate("/"), 2000);
        } catch (e: any) {
            console.error(e);
            alert("Gagal memulai upload: " + e.message);
        }
        setImporting(false);
    };

    return (
        <div className="max-w-3xl mx-auto">
            <header className="mb-8">
                <h1 className="text-3xl font-bold tracking-tight">Import Novel</h1>
                <p className="text-slate-500 mt-1">Upload file ZIP berisi chapter-chapter novel (chapter_XXXX.txt).</p>
            </header>

            {success ? (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-8 rounded-2xl text-center">
                    <CheckCircle2 size={48} className="mx-auto text-emerald-500 mb-4" />
                    <h2 className="text-xl font-semibold mb-2">Import Berhasil!</h2>
                    <p>Novel telah ditambahkan dan siap untuk diupload.</p>
                </div>
            ) : (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm space-y-6">
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">URL Novel Fizzo</label>
                        <div className="relative">
                            <LinkIcon className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                            <input 
                                type="text" 
                                value={novelUrl}
                                onChange={(e) => setNovelUrl(e.target.value)}
                                placeholder="https://author.fizzo.org/main/writer/chapters/..." 
                                className="w-full pl-10 pr-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
                            />
                        </div>
                    </div>

                    {!scanResult && !scanning && (
                        <div 
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={handleDrop}
                            className="border-2 border-dashed border-slate-300 rounded-xl p-10 text-center hover:bg-slate-50 transition-colors"
                        >
                            <UploadCloud size={48} className="mx-auto text-blue-500 mb-4" />
                            <h3 className="text-lg font-medium text-slate-800 mb-1">Drag & Drop file ZIP ke sini</h3>
                            <p className="text-slate-500 text-sm mb-6">Pastikan berisi file .txt berurutan</p>
                            
                            <input 
                                type="file" 
                                id="file-upload" 
                                className="hidden" 
                                accept=".zip"
                                onChange={(e) => {
                                    if (e.target.files && e.target.files[0]) {
                                        handleFileSelect(e.target.files[0]);
                                    }
                                }}
                            />
                            <label 
                                htmlFor="file-upload" 
                                className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-lg font-medium cursor-pointer transition-colors inline-block"
                            >
                                Pilih File ZIP
                            </label>
                        </div>
                    )}

                    {scanning && (
                        <div className="text-center p-12 bg-slate-50 rounded-xl border border-slate-200 animate-pulse">
                            <p className="font-medium text-blue-600">Melakukan scanning isi ZIP...</p>
                        </div>
                    )}

                    {scanResult && !scanResult.valid && (
                        <div className="bg-red-50 border border-red-200 p-6 rounded-xl">
                            <div className="flex items-center gap-2 text-red-700 mb-4 font-semibold">
                                <XCircle size={20} />
                                <h3>Validasi Gagal</h3>
                            </div>
                            <ul className="list-disc pl-5 space-y-1 text-sm text-red-600">
                                {scanResult.errors.map((err: string, i: number) => (
                                    <li key={i}>{err}</li>
                                ))}
                            </ul>
                            <button 
                                onClick={() => setScanResult(null)}
                                className="mt-6 text-sm bg-white border border-red-300 text-red-700 px-4 py-2 rounded shadow-sm hover:bg-red-50"
                            >
                                Coba File Lain
                            </button>
                        </div>
                    )}

                    {scanResult && scanResult.valid && (
                        <div className="space-y-6">
                            <div className="bg-slate-50 border border-slate-200 p-6 rounded-xl text-sm">
                                <div className="grid grid-cols-2 gap-y-4">
                                    <div className="col-span-2">
                                        <p className="text-slate-500">Novel</p>
                                        <p className="font-medium text-slate-800 text-base">{scanResult.name}</p>
                                    </div>
                                    <div>
                                        <p className="text-slate-500">File ZIP</p>
                                        <p className="font-medium text-slate-800">{file?.name}</p>
                                    </div>
                                    <div>
                                        <p className="text-slate-500">Total Chapter</p>
                                        <p className="font-medium text-slate-800">{scanResult.total}</p>
                                    </div>
                                    <div>
                                        <p className="text-slate-500">Chapter Pertama</p>
                                        <p className="font-medium text-slate-800">{String(scanResult.first).padStart(4, '0')}</p>
                                    </div>
                                    <div>
                                        <p className="text-slate-500">Chapter Terakhir</p>
                                        <p className="font-medium text-slate-800">{String(scanResult.last).padStart(4, '0')}</p>
                                    </div>
                                    <div className="col-span-2 pt-2 border-t border-slate-200">
                                        <p className="text-emerald-600 font-medium flex items-center gap-1.5"><CheckCircle2 size={16}/> Semua file valid.</p>
                                    </div>
                                </div>
                            </div>
                            
                            <div className="bg-blue-50/50 p-6 border border-blue-100 rounded-xl space-y-4">
                                <h3 className="font-medium text-blue-900">Pengaturan Jadwal</h3>
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                    <div>
                                        <label className="block text-sm font-medium text-slate-700 mb-1">Bab per Hari</label>
                                        <input type="number" value={chaptersPerDay} onChange={e => setChaptersPerDay(parseInt(e.target.value) || 1)} min="1" className="w-full px-3 py-2 border border-slate-300 rounded-md" />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-slate-700 mb-1">Jam Publish</label>
                                        <input type="time" value={publishTime} onChange={e => setPublishTime(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-slate-700 mb-1">Tanggal Mulai</label>
                                        <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
                                    </div>
                                </div>
                            </div>

                            <div className="flex gap-4 pt-4 border-t border-slate-100">
                                <button 
                                    onClick={() => setScanResult(null)}
                                    className="flex-1 bg-white border border-slate-300 text-slate-700 px-4 py-3 rounded-lg font-medium hover:bg-slate-50 transition-colors"
                                >
                                    Batal
                                </button>
                                <button 
                                    onClick={handleUpload}
                                    disabled={importing || !novelUrl}
                                    className="flex-1 bg-blue-600 hover:bg-blue-700 text-white px-4 py-3 rounded-lg font-medium transition-colors disabled:opacity-50"
                                >
                                    {importing ? "Menyimpan..." : "Mulai Upload"}
                                </button>
                            </div>
                            {!novelUrl && (
                                <p className="text-amber-600 text-sm text-center flex items-center justify-center gap-1"><AlertCircle size={14}/> Harap isi URL Novel Fizzo terlebih dahulu.</p>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
