import { useState, useEffect } from "react";
import { api } from "../lib/api";
import { Settings as SettingsIcon, LogIn, Globe, Bug } from "lucide-react";

export default function Settings() {
    const [cookies, setCookies] = useState("");
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<{type: 'success' | 'error', text: string} | null>(null);
    const [devMode, setDevMode] = useState(false);

    useEffect(() => {
        api.getDebugState().then(state => setDevMode(state?.isDeveloperMode ?? false));
    }, []);

    const handleSaveCookies = async () => {
        setSaving(true);
        setMessage(null);
        try {
            const res = await fetch("/api/fizzo/cookies", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ cookies })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error);
            setMessage({ type: 'success', text: "Cookies berhasil disimpan!" });
            setCookies("");
        } catch (e: any) {
            setMessage({ type: 'error', text: "Gagal menyimpan cookies: " + e.message });
        }
        setSaving(false);
    };

    const toggleDevMode = async () => {
        const newVal = !devMode;
        setDevMode(newVal);
        try {
            await api.setDeveloperMode(newVal);
        } catch (e) {
            console.error("Failed to toggle dev mode");
        }
    };

    return (
        <div className="max-w-4xl mx-auto space-y-8">
            <header className="flex items-center gap-3">
                <SettingsIcon size={32} className="text-slate-400" />
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">System Settings</h1>
                    <p className="text-slate-500 mt-1">Configure your Fizzo Upload Manager</p>
                </div>
            </header>
            
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex justify-between items-center">
                <div>
                    <h2 className="text-xl font-semibold flex items-center gap-2 mb-1">
                        <Bug className="text-purple-500" /> Developer Mode
                    </h2>
                    <p className="text-slate-500 text-sm">
                        Enable advanced debugging, real-time Playwright monitors, network logging, and detailed error reports in the dashboard.
                    </p>
                </div>
                <button 
                    onClick={toggleDevMode}
                    className={`relative inline-flex h-7 w-14 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 ${devMode ? 'bg-blue-600' : 'bg-slate-200'}`}
                >
                    <span className="sr-only">Use setting</span>
                    <span 
                        className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${devMode ? 'translate-x-7' : 'translate-x-0'}`} 
                    />
                </button>
            </div>

            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
                    <Globe className="text-blue-500" /> Playwright Configuration (Cookies)
                </h2>
                <p className="text-slate-600 mb-6 text-sm">
                    Karena aplikasi berjalan di cloud (headless), browser login tidak dapat ditampilkan. 
                    Silakan login ke Fizzo Author di browser komputer Anda, buka Developer Tools (F12) -{">"} Application -{">"} Cookies, 
                    lalu copy semua cookies atau gunakan ekstensi "EditThisCookie" / "Get cookies.txt" dan paste di bawah ini dalam format JSON.
                </p>
                
                {message && (
                    <div className={`p-4 mb-4 rounded-lg text-sm font-medium ${message.type === 'success' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
                        {message.text}
                    </div>
                )}
                <textarea 
                    value={cookies}
                    onChange={e => setCookies(e.target.value)}
                    placeholder='[{"name": "sessionid", "value": "...", "domain": ".fizzo.org"}]'
                    className="w-full h-48 p-4 mb-4 font-mono text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
                
                <button 
                    onClick={handleSaveCookies}
                    disabled={saving || !cookies}
                    className="flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white px-5 py-2.5 rounded-lg font-medium transition-colors disabled:opacity-50"
                >
                    <LogIn size={18} />
                    {saving ? "Menyimpan & Menguji Koneksi..." : "Simpan Cookies"}
                </button>
            </div>
        </div>
    );
}
