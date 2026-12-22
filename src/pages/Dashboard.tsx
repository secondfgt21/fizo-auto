import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { Play, Pause, Settings, FileText, CheckCircle2, XCircle, Link as LinkIcon, Bug, Activity, Terminal, X, Trash2, AlertTriangle, Gauge, Clock } from "lucide-react";

function shortenUrl(url: string | null | undefined): string {
  if (!url) return 'No URL configured';
  if (url.length <= 40) return url;
  try {
    const urlObj = new URL(url);
    const origin = urlObj.origin;
    const suffix = url.slice(-20);
    return `${origin}/...${suffix}`;
  } catch (e) {
    return url.substring(0, 20) + "..." + url.slice(-15);
  }
}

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

export default function Dashboard() {
  const [novels, setNovels] = useState<any[]>([]);
  const [testing, setTesting] = useState<Record<number, boolean>>({});
  const [testResult, setTestResult] = useState<Record<number, any>>({});
  const [debugState, setDebugState] = useState<any>(null);

  // Configuration Modal States
  const [selectedNovelForConfig, setSelectedNovelForConfig] = useState<any | null>(null);
  const [editStartChapter, setEditStartChapter] = useState<number>(1);
  const [editChaptersPerDay, setEditChaptersPerDay] = useState<number>(3);
  const [editPublishTime, setEditPublishTime] = useState<string>("08:00");
  const [editStartDate, setEditStartDate] = useState<string>("");
  const [editMode, setEditMode] = useState<string>("Scheduled");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [deletingNovel, setDeletingNovel] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const openConfigModal = (novel: any) => {
      setSelectedNovelForConfig(novel);
      setEditStartChapter(novel.start_chapter || 1);
      setEditChaptersPerDay(novel.chapters_per_day || 3);
      setEditPublishTime(novel.publish_time || "08:00");
      setEditStartDate(novel.start_date || new Date().toISOString().split('T')[0]);
      setEditMode(novel.mode || "Scheduled");
      setShowDeleteConfirm(false);
      setDeleteError(null);
  };

  const handleSaveConfig = async () => {
      if (!selectedNovelForConfig) return;
      setSavingConfig(true);
      try {
          await api.configureNovel(selectedNovelForConfig.id, {
              start_chapter: editStartChapter,
              chapters_per_day: editChaptersPerDay,
              publish_time: editPublishTime,
              start_date: editStartDate,
              mode: editMode
          });
          setSelectedNovelForConfig(null);
          loadNovels();
      } catch (e: any) {
          console.error("Failed to save config", e);
      } finally {
          setSavingConfig(false);
      }
  };

  const handleDeleteNovel = async () => {
      if (!selectedNovelForConfig) return;
      setDeletingNovel(true);
      setDeleteError(null);
      try {
          const res = await api.deleteNovel(selectedNovelForConfig.id);
          if (res.success) {
              setSelectedNovelForConfig(null);
              loadNovels();
          } else {
              setDeleteError(res.error || "Gagal menghapus novel");
          }
      } catch (e: any) {
          console.error("Failed to delete novel", e);
          setDeleteError(e.message || "Terjadi kesalahan saat menghapus novel");
      } finally {
          setDeletingNovel(false);
      }
  };

  useEffect(() => {
    loadNovels();
    loadDebugState();
    const interval = setInterval(() => {
        loadNovels();
        loadDebugState();
    }, 2000);
    return () => clearInterval(interval);
  }, []);

  const loadNovels = async () => {
    try {
      const data = await api.getNovels();
      setNovels(data);
    } catch (e) {
      console.error("Failed to load novels", e);
    }
  };

  const loadDebugState = async () => {
      try {
          const state = await api.getDebugState();
          setDebugState(state);
      } catch (e) {
          console.error("Failed to load debug state", e);
      }
  };

  const handleStart = async (id: number) => {
      await api.startQueue(id);
      loadNovels();
  };

  const handlePause = async (id: number) => {
      await api.pauseQueue(id);
      loadNovels();
  };

  const handleTest = async (novel: any) => {
      setTesting(prev => ({...prev, [novel.id]: true}));
      try {
          const result = await api.testConnection(novel.novel_url);
          setTestResult(prev => ({...prev, [novel.id]: result}));
      } catch (e: any) {
          setTestResult(prev => ({...prev, [novel.id]: { success: false, error: e.message }}));
      }
      setTesting(prev => ({...prev, [novel.id]: false}));
  };

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-slate-500 mt-1">Manage and monitor your novel uploads.</p>
        </div>
        <Link 
            to="/settings"
            className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-4 py-2 rounded-lg font-medium transition-colors border border-slate-300 flex items-center gap-2"
        >
            <Settings size={18} /> Configure
        </Link>
      </header>

      {debugState && (debugState.isDeveloperMode || debugState.novelId) && (
        <div className="bg-slate-900 text-slate-300 rounded-2xl border border-slate-700 shadow-xl overflow-hidden font-mono text-sm">
            <div className="bg-slate-950 px-4 py-3 flex justify-between items-center border-b border-slate-800">
                <div className="flex items-center gap-2 text-slate-100 font-semibold">
                    <Activity size={18} className="text-blue-500" />
                    Real-time Upload Monitor {debugState.isDeveloperMode && <span className="bg-blue-600 text-white text-[10px] px-2 py-0.5 rounded-full ml-2">DEV MODE</span>}
                </div>
                {debugState.chapterNumber && (
                    <div className="text-emerald-400 font-bold">Chapter {debugState.chapterNumber}</div>
                )}
            </div>
            
            <div className="p-4 md:p-6 grid md:grid-cols-2 gap-6">
                <div className="space-y-4">
                    <div>
                        <div className="text-xs text-slate-500 mb-1 uppercase tracking-wider">Current Progress</div>
                        <div className="flex justify-between items-end mb-2">
                            <span className="text-white text-lg">{debugState.currentStepName || 'Idle'}</span>
                            <span className="text-slate-400">{debugState.currentStepIndex} / {debugState.totalSteps}</span>
                        </div>
                        <div className="w-full bg-slate-800 h-2.5 rounded-full overflow-hidden">
                            <div 
                                className="bg-blue-500 h-full transition-all duration-500"
                                style={{ width: `${Math.max(0, (debugState.currentStepIndex / debugState.totalSteps) * 100)}%` }}
                            />
                        </div>
                    </div>
                    
                    {debugState.isDeveloperMode && (
                        <div className="bg-slate-800 rounded-lg p-3 space-y-2 text-xs">
                            <div className="flex justify-between"><span className="text-slate-500">Action:</span> <span className="text-blue-300">{debugState.currentAction || '-'}</span></div>
                            <div className="flex justify-between"><span className="text-slate-500">Waiting For:</span> <span className="text-emerald-300">{debugState.waitingSelector || '-'}</span></div>
                            <div className="flex justify-between"><span className="text-slate-500">Timeout:</span> <span>{debugState.timeoutCounter} ms</span></div>
                            <div className="flex justify-between"><span className="text-slate-500">Retry:</span> <span className={debugState.retryCounter > 1 ? "text-amber-400 font-bold" : ""}>{debugState.retryCounter} / {debugState.maxRetries}</span></div>
                        </div>
                    )}

                    <div className="space-y-2">
                        <div className="text-xs text-slate-500 uppercase tracking-wider">Timeline</div>
                        <div className="bg-slate-950 rounded-lg p-3 max-h-48 overflow-y-auto space-y-1.5 text-xs">
                            {debugState.timeline.length === 0 ? (
                                <span className="text-slate-600">No active process</span>
                            ) : debugState.timeline.map((item: any, i: number) => (
                                <div key={i} className="flex justify-between items-center">
                                    <span className="flex items-center gap-2">
                                        {item.status === 'success' && <span className="text-emerald-500">✓</span>}
                                        {item.status === 'failed' && <span className="text-red-500">✗</span>}
                                        {item.status === 'running' && <span className="text-blue-500 animate-spin">◒</span>}
                                        <span className={item.status === 'running' ? "text-white" : "text-slate-400"}>{item.name}</span>
                                    </span>
                                    {item.durationMs > 0 && <span className="text-slate-500">{(item.durationMs / 1000).toFixed(1)}s</span>}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="space-y-4">
                    {debugState.error ? (
                        <div className="bg-red-950/30 border border-red-900 rounded-lg p-4 space-y-3">
                            <div className="flex items-center gap-2 text-red-400 font-bold">
                                <XCircle size={18} /> Error: {debugState.error.category}
                            </div>
                            <div className="bg-black/40 rounded p-2 text-xs text-red-200 overflow-x-auto">
                                {debugState.error.message}
                            </div>
                            <div className="flex gap-2 text-xs font-sans">
                                {debugState.errorScreenshotUrl && (
                                    <a href={debugState.errorScreenshotUrl} target="_blank" className="bg-slate-800 hover:bg-slate-700 px-3 py-1.5 rounded transition">View Screenshot</a>
                                )}
                                {debugState.errorHtmlUrl && (
                                    <a href={debugState.errorHtmlUrl} target="_blank" className="bg-slate-800 hover:bg-slate-700 px-3 py-1.5 rounded transition">View HTML</a>
                                )}
                            </div>
                        </div>
                    ) : debugState.isDeveloperMode ? (
                        <div className="bg-slate-950 rounded-lg p-3 max-h-64 overflow-y-auto space-y-2">
                            <div className="text-xs text-slate-500 uppercase tracking-wider mb-2 sticky top-0 bg-slate-950 pb-2">Browser Console</div>
                            {debugState.browserConsole.length === 0 ? (
                                <span className="text-slate-600 text-xs">No logs</span>
                            ) : debugState.browserConsole.slice(-10).map((log: any, i: number) => (
                                <div key={i} className="text-[10px] break-all">
                                    <span className={log.type === 'error' ? 'text-red-400' : log.type === 'warning' ? 'text-amber-400' : 'text-slate-500'}>[{log.type}]</span>{' '}
                                    <span className="text-slate-300">{log.text}</span>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="h-full border-2 border-dashed border-slate-800 rounded-xl flex items-center justify-center text-slate-600 text-sm p-6 text-center">
                            Enable Developer Mode in Settings to view console logs and detailed selectors.
                        </div>
                    )}
                </div>
            </div>
        </div>
      )}

      <div className="grid gap-6">
        {novels.length === 0 ? (
            <div className="text-center py-24 bg-white rounded-2xl border border-slate-200">
                <FileText className="mx-auto text-slate-300 mb-4" size={48} />
                <h3 className="text-lg font-medium text-slate-700">No novels imported</h3>
                <p className="text-slate-500 mt-2">Import a novel to start automating your uploads.</p>
            </div>
        ) : novels.map(novel => {
            const progress = novel.total_chapters > 0 
                 ? Math.round((novel.uploaded_chapters / novel.total_chapters) * 100) 
                 : 0;

            return (
                <div key={novel.id} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-6">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                        <div className="flex-1">
                            <div className="flex items-center gap-3 mb-2">
                                <h2 className="text-xl font-semibold">{novel.name}</h2>
                                <span className={`px-2.5 py-1 rounded-full text-xs font-medium uppercase tracking-wider
                                    ${novel.status === 'uploading' ? 'bg-blue-100 text-blue-700' : ''}
                                    ${novel.status === 'paused' ? 'bg-amber-100 text-amber-700' : ''}
                                    ${novel.status === 'idle' ? 'bg-slate-100 text-slate-700' : ''}
                                    ${novel.status === 'completed' ? 'bg-emerald-100 text-emerald-700' : ''}
                                    ${novel.status === 'error' ? 'bg-red-100 text-red-700' : ''}
                                `}>
                                    {novel.status}
                                </span>
                            </div>
                            <div className="text-sm text-slate-500 flex flex-wrap gap-x-4 gap-y-2 mb-4">
                                <span className="font-medium text-slate-700">Book ID: {novel.book_id || 'Unknown'}</span>
                                <span>{novel.uploaded_chapters} / {novel.total_chapters} Chapters</span>
                                <span>{novel.word_count.toLocaleString()} Words</span>
                            </div>
                            
                            <div className="space-y-2">
                                <div className="flex justify-between text-xs text-slate-600 font-medium">
                                    <span>Progress</span>
                                    <span>{progress}%</span>
                                </div>
                                <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                                    <div 
                                         className="bg-blue-600 h-full transition-all duration-500 ease-out"
                                         style={{ width: `${progress}%` }}
                                    />
                                </div>
                            </div>

                            {(novel.status === 'uploading' || (novel.session_chapters && novel.session_chapters > 0)) && (
                                <div className="mt-3 grid grid-cols-2 gap-4 bg-slate-50 border border-slate-100 rounded-xl p-3 text-xs text-slate-600">
                                    <div className="flex items-center gap-2">
                                        <Gauge size={16} className="text-slate-400 shrink-0" />
                                        <div>
                                            <span className="text-slate-400 block text-[10px] font-medium uppercase tracking-wider">Kecepatan</span>
                                            <span className="font-semibold text-slate-800 font-mono">
                                                {calculateSpeed(novel)}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Clock size={16} className="text-slate-400 shrink-0" />
                                        <div>
                                            <span className="text-slate-400 block text-[10px] font-medium uppercase tracking-wider">Estimasi Selesai</span>
                                            <span className="font-semibold text-blue-600 font-mono">
                                                {calculateETA(novel)}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {novel.last_error_message && (
                                <div className="mt-4 bg-red-50 border border-red-100 rounded-xl p-4 text-sm text-red-800 space-y-2 text-left">
                                    <div className="flex items-center gap-1.5 font-semibold text-red-900">
                                        <XCircle size={16} className="text-red-600" />
                                        <span>Last Error:</span>
                                    </div>
                                    <p className="font-mono text-xs bg-white border border-red-100 p-2 rounded max-h-24 overflow-y-auto text-red-700 whitespace-pre-wrap break-all">
                                        {novel.last_error_message}
                                    </p>
                                    <div className="flex gap-3 text-xs">
                                        {novel.last_error_screenshot && (
                                            <a 
                                                href={novel.last_error_screenshot} 
                                                target="_blank" 
                                                rel="noreferrer" 
                                                className="text-blue-600 hover:text-blue-800 font-semibold underline flex items-center gap-1"
                                            >
                                                View Last Error Screenshot
                                            </a>
                                        )}
                                        {novel.last_error_html && (
                                            <a 
                                                href={novel.last_error_html} 
                                                target="_blank" 
                                                rel="noreferrer" 
                                                className="text-blue-600 hover:text-blue-800 font-semibold underline flex items-center gap-1"
                                            >
                                                View HTML Dump
                                            </a>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                        
                        <div className="flex gap-2 shrink-0">
                            {novel.status !== 'uploading' ? (
                                <button 
                                     onClick={() => handleStart(novel.id)}
                                    className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg font-medium transition-colors"
                                >
                                    <Play size={18} /> Start
                                </button>
                            ) : (
                                <button 
                                     onClick={() => handlePause(novel.id)}
                                    className="flex items-center gap-2 bg-amber-500 hover:bg-amber-600 text-white px-4 py-2 rounded-lg font-medium transition-colors"
                                >
                                    <Pause size={18} /> Pause
                                </button>
                            )}
                            <button 
                                onClick={() => openConfigModal(novel)}
                                className="flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-700 w-10 h-10 rounded-lg transition-colors"
                                title="Pengaturan Novel"
                            >
                                <Settings size={18} />
                            </button>
                        </div>
                    </div>
                    
                    <div className="mt-2 pt-4 border-t border-slate-100 flex items-center justify-between">
                         <div className="text-sm flex-1">
                             {testing[novel.id] ? (
                                 <span className="text-blue-500 animate-pulse font-medium">Testing connection to Fizzo...</span>
                             ) : testResult[novel.id] ? (
                                 testResult[novel.id].success ? (
                                     <span className="text-emerald-600 flex items-center gap-1.5 font-medium"><CheckCircle2 size={16}/> Connection Success: "{testResult[novel.id].title}" ({testResult[novel.id].chapters} chapters found).</span>
                                 ) : (
                                     <div className="flex flex-col gap-2">
                                         <span className="text-red-500 flex items-center gap-1.5 font-medium"><XCircle size={16}/> {testResult[novel.id].error}</span>
                                         {debugState?.isDeveloperMode && testResult[novel.id].debug && (
                                             <div className="bg-slate-50 p-3 rounded border border-slate-200 text-xs font-mono text-slate-700 overflow-x-auto">
                                                 <div className="font-semibold mb-1 text-slate-900 border-b border-slate-200 pb-1 flex items-center gap-1"><Bug size={12}/> Debug Info</div>
                                                 <div><span className="text-slate-500">Original URL:</span> {testResult[novel.id].debug.originalUrl || '-'}</div>
                                                 <div><span className="text-slate-500">Final URL:</span> {testResult[novel.id].debug.finalUrl || '-'}</div>
                                                 <div><span className="text-slate-500">HTTP Status:</span> {testResult[novel.id].debug.httpStatus || '-'}</div>
                                                 <div><span className="text-slate-500">Book ID:</span> {testResult[novel.id].debug.bookId || '-'}</div>
                                                 <div className="mt-1">
                                                     {testResult[novel.id].debug.screenshotUrl && <a href={testResult[novel.id].debug.screenshotUrl} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline mr-3">View Screenshot</a>}
                                                     {testResult[novel.id].debug.htmlUrl && <a href={testResult[novel.id].debug.htmlUrl} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">View HTML Dump</a>}
                                                 </div>
                                             </div>
                                         )}
                                     </div>
                                 )
                             ) : (
                                 null
                             )}
                         </div>
                         <button 
                              onClick={() => handleTest(novel)}
                             disabled={testing[novel.id] || novel.status === 'uploading'}
                             className="text-sm text-blue-600 hover:text-blue-800 font-medium disabled:opacity-50 shrink-0 ml-4 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-md transition-colors"
                         >
                             Test Connection
                         </button>
                    </div>
                </div>
            )
        })}
      </div>

      {selectedNovelForConfig && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150 text-slate-800">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <h3 className="text-lg font-semibold text-slate-900">
                {showDeleteConfirm ? "Hapus Novel" : "Pengaturan Novel"}
              </h3>
              <button 
                onClick={() => setSelectedNovelForConfig(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {showDeleteConfirm ? (
              /* Delete Confirmation View */
              <div className="p-6 space-y-6">
                <div className="flex items-start gap-3 bg-red-50 border border-red-200 p-4 rounded-xl text-red-800">
                  <AlertTriangle className="text-red-500 shrink-0 mt-0.5" size={24} />
                  <div>
                    <h4 className="font-semibold text-red-950">Tindakan ini tidak dapat dibatalkan!</h4>
                    <p className="text-sm mt-1 text-red-850">
                      Apakah Anda yakin ingin menghapus novel <strong className="text-red-950">"{selectedNovelForConfig.name}"</strong>?
                    </p>
                    <p className="text-xs mt-2 text-red-700">
                      Tindakan ini akan menghapus data novel dari database, riwayat upload (logs), serta semua file text chapter yang tersimpan di server.
                    </p>
                  </div>
                </div>

                {deleteError && (
                  <div className="bg-red-50 border border-red-200 text-red-800 p-3 rounded-lg text-sm font-medium flex items-center gap-2">
                    <XCircle size={16} className="text-red-500 shrink-0" />
                    <span>{deleteError}</span>
                  </div>
                )}

                <div className="flex gap-3">
                  <button
                    onClick={() => setShowDeleteConfirm(false)}
                    disabled={deletingNovel}
                    className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-2.5 rounded-lg font-medium transition-colors border border-slate-300 disabled:opacity-50"
                  >
                    Batal
                  </button>
                  <button
                    onClick={handleDeleteNovel}
                    disabled={deletingNovel}
                    className="flex-1 bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-lg font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <Trash2 size={16} />
                    {deletingNovel ? "Menghapus..." : "Ya, Hapus Permanen"}
                  </button>
                </div>
              </div>
            ) : (
              /* Config Editor View */
              <div className="p-6 space-y-6">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">Nama Novel</label>
                  <div className="text-slate-800 font-medium bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    {selectedNovelForConfig.name}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">Mulai Chapter</label>
                    <input 
                      type="number" 
                      value={editStartChapter} 
                      onChange={e => setEditStartChapter(parseInt(e.target.value) || 1)} 
                      min="1" 
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none" 
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">Bab per Hari</label>
                    <input 
                      type="number" 
                      value={editChaptersPerDay} 
                      onChange={e => setEditChaptersPerDay(parseInt(e.target.value) || 1)} 
                      min="1" 
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none" 
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">Jam Publish</label>
                    <input 
                      type="time" 
                      value={editPublishTime} 
                      onChange={e => setEditPublishTime(e.target.value)} 
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none" 
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">Tanggal Mulai</label>
                    <input 
                      type="date" 
                      value={editStartDate} 
                      onChange={e => setEditStartDate(e.target.value)} 
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none" 
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">Mode</label>
                  <select 
                    value={editMode} 
                    onChange={e => setEditMode(e.target.value)} 
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  >
                    <option value="Scheduled">Scheduled</option>
                    <option value="Manual">Manual</option>
                  </select>
                </div>

                <div className="pt-4 border-t border-slate-100 flex justify-between items-center">
                  <button
                    onClick={() => setShowDeleteConfirm(true)}
                    type="button"
                    className="text-red-600 hover:text-red-700 hover:bg-red-50 px-3 py-2 rounded-lg font-medium transition-colors flex items-center gap-1.5 text-sm"
                  >
                    <Trash2 size={16} />
                    Hapus Novel
                  </button>

                  <div className="flex gap-2">
                    <button
                      onClick={() => setSelectedNovelForConfig(null)}
                      type="button"
                      className="bg-white border border-slate-300 text-slate-700 px-4 py-2 rounded-lg font-medium hover:bg-slate-50 transition-colors text-sm"
                    >
                      Batal
                    </button>
                    <button
                      onClick={handleSaveConfig}
                      disabled={savingConfig}
                      type="button"
                      className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg font-medium transition-colors text-sm disabled:opacity-50"
                    >
                      {savingConfig ? "Menyimpan..." : "Simpan Perubahan"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
