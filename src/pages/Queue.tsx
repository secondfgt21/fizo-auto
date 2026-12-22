import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { ListVideo, Gauge, Clock } from "lucide-react";

function calculateSpeed(novel: any): string {
  if (!novel.upload_started_at || !novel.session_chapters || novel.session_chapters === 0) {
    return "Menghitung...";
  }
  const start = new Date(novel.upload_started_at).getTime();
  const now = Date.now();
  const elapsedSeconds = (now - start) / 1000;
  if (elapsedSeconds <= 0) return "Menghitung...";
  
  const chapters = novel.session_chapters;
  const speedSecondsPerChapter = elapsedSeconds / chapters;
  
  if (speedSecondsPerChapter < 60) {
    return `${speedSecondsPerChapter.toFixed(1)} dtk/bab`;
  } else {
    const speedMins = speedSecondsPerChapter / 60;
    return `${speedMins.toFixed(1)} mnt/bab`;
  }
}

function calculateETA(novel: any): string {
  if (!novel.upload_started_at || !novel.session_chapters || novel.session_chapters === 0) {
    return "Menghitung...";
  }
  const start = new Date(novel.upload_started_at).getTime();
  const now = Date.now();
  const elapsedSeconds = (now - start) / 1000;
  if (elapsedSeconds <= 0) return "Menghitung...";
  
  const chapters = novel.session_chapters;
  const speedSecondsPerChapter = elapsedSeconds / chapters;
  
  const remainingChapters = Math.max(0, novel.total_chapters - novel.uploaded_chapters);
  if (remainingChapters === 0) return "Selesai";
  
  const etaSeconds = remainingChapters * speedSecondsPerChapter;
  
  if (etaSeconds < 60) {
    return `${Math.round(etaSeconds)} dtk`;
  } else if (etaSeconds < 3600) {
    const mins = Math.floor(etaSeconds / 60);
    const secs = Math.round(etaSeconds % 60);
    return `${mins} mnt ${secs} dtk`;
  } else {
    const hours = Math.floor(etaSeconds / 3600);
    const mins = Math.round((etaSeconds % 3600) / 60);
    return `${hours} jam ${mins} mnt`;
  }
}

export default function Queue() {
    const [novels, setNovels] = useState<any[]>([]);

    useEffect(() => {
        api.getNovels().then(setNovels);
        const interval = setInterval(() => {
            api.getNovels().then(setNovels);
        }, 2000);
        return () => clearInterval(interval);
    }, []);

    const queued = novels.filter(n => n.status === 'uploading' || n.status === 'paused');

    return (
        <div className="max-w-4xl mx-auto">
            <header className="mb-8">
                <h1 className="text-3xl font-bold tracking-tight">Upload Queue</h1>
                <p className="text-slate-500 mt-1">Manage novels currently in the upload process.</p>
            </header>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                {queued.length === 0 ? (
                    <div className="text-center py-16">
                        <ListVideo className="mx-auto text-slate-300 mb-4" size={48} />
                        <p className="text-slate-500">No active uploads in queue.</p>
                    </div>
                ) : (
                    <table className="w-full text-left">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-sm">
                            <tr>
                                <th className="px-6 py-4 font-medium">Novel Name</th>
                                <th className="px-6 py-4 font-medium">Progress</th>
                                <th className="px-6 py-4 font-medium">Status</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {queued.map(novel => {
                                const percent = novel.total_chapters > 0 
                                    ? Math.round((novel.uploaded_chapters / novel.total_chapters) * 100) 
                                    : 0;

                                return (
                                    <tr key={novel.id}>
                                        <td className="px-6 py-4">
                                            <div className="font-medium text-slate-800">{novel.name}</div>
                                            {(novel.status === 'uploading' || (novel.session_chapters && novel.session_chapters > 0)) && (
                                                <div className="text-xs text-slate-500 flex gap-4 mt-1.5 font-mono">
                                                    <span className="flex items-center gap-1">
                                                        <Gauge size={12} className="text-slate-400" />
                                                        Kecepatan: {calculateSpeed(novel)}
                                                    </span>
                                                    <span className="flex items-center gap-1 text-blue-600 font-medium">
                                                        <Clock size={12} className="text-blue-500" />
                                                        ETA: {calculateETA(novel)}
                                                    </span>
                                                </div>
                                            )}
                                        </td>
                                        <td className="px-6 py-4">
                                            <div className="flex flex-col gap-1.5 max-w-xs">
                                                <div className="text-xs text-slate-600 font-medium">
                                                    {novel.uploaded_chapters} / {novel.total_chapters} ({percent}%)
                                                </div>
                                                <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                                                    <div 
                                                        className="bg-blue-600 h-full transition-all duration-500 ease-out"
                                                        style={{ width: `${percent}%` }}
                                                    />
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4">
                                            <span className={`px-2.5 py-1 rounded-full text-xs font-medium uppercase tracking-wider
                                                ${novel.status === 'uploading' ? 'bg-blue-100 text-blue-700' : 'bg-amber-100 text-amber-700'}
                                            `}>
                                                {novel.status}
                                            </span>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
}
