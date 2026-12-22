import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { ScrollText, Search } from "lucide-react";
import { format } from "date-fns";

export default function Logs() {
    const [logs, setLogs] = useState<any[]>([]);

    useEffect(() => {
        loadLogs();
        const interval = setInterval(loadLogs, 3000);
        return () => clearInterval(interval);
    }, []);

    const loadLogs = async () => {
        const data = await api.getLogs();
        setLogs(data);
    };

    return (
        <div className="max-w-5xl mx-auto">
            <header className="mb-8 flex justify-between items-center">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">System Logs</h1>
                    <p className="text-slate-500 mt-1">Real-time upload activities and system events.</p>
                </div>
                <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                    <input 
                        type="text" 
                        placeholder="Search logs..." 
                        className="pl-10 pr-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                </div>
            </header>

            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                {logs.length === 0 ? (
                     <div className="text-center py-16">
                        <ScrollText className="mx-auto text-slate-300 mb-4" size={48} />
                        <p className="text-slate-500">No logs available.</p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                <tr>
                                    <th className="px-6 py-3 font-medium">Timestamp</th>
                                    <th className="px-6 py-3 font-medium">Novel ID</th>
                                    <th className="px-6 py-3 font-medium">Status</th>
                                    <th className="px-6 py-3 font-medium">Message</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {logs.map(log => (
                                    <tr key={log.id} className="hover:bg-slate-50 transition-colors">
                                        <td className="px-6 py-3 text-slate-500 whitespace-nowrap">
                                            {format(new Date(log.timestamp), "yyyy-MM-dd HH:mm:ss")}
                                        </td>
                                        <td className="px-6 py-3 font-medium text-slate-700">#{log.novel_id}</td>
                                        <td className="px-6 py-3">
                                            <span className={`px-2 py-1 rounded-full text-xs font-medium uppercase
                                                ${log.status === 'success' ? 'text-emerald-700 bg-emerald-100' : ''}
                                                ${log.status === 'error' ? 'text-red-700 bg-red-100' : ''}
                                                ${log.status === 'processing' ? 'text-blue-700 bg-blue-100' : ''}
                                                ${log.status === 'info' ? 'text-slate-700 bg-slate-100' : ''}
                                            `}>
                                                {log.status}
                                            </span>
                                        </td>
                                        <td className="px-6 py-3 text-slate-800">{log.message}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}
