import { BrowserRouter, Routes, Route, Link, useLocation } from "react-router-dom";
import { BookOpen, UploadCloud, ListVideo, ScrollText, Settings as SettingsIcon } from "lucide-react";

import Dashboard from "./pages/Dashboard";
import ImportNovel from "./pages/ImportNovel";
import Queue from "./pages/Queue";
import Logs from "./pages/Logs";
import Settings from "./pages/Settings";

function Sidebar() {
  const location = useLocation();
  
  const links = [
    { to: "/", icon: BookOpen, label: "Dashboard" },
    { to: "/import", icon: UploadCloud, label: "Import" },
    { to: "/queue", icon: ListVideo, label: "Queue" },
    { to: "/logs", icon: ScrollText, label: "Logs" },
    { to: "/settings", icon: SettingsIcon, label: "Settings" }
  ];

  return (
    <div className="w-full md:w-64 md:min-h-screen bg-slate-900 text-white p-4 flex md:flex-col items-center md:items-stretch gap-2 shrink-0 overflow-x-auto">
      <div className="text-xl font-bold md:mb-8 px-2 flex items-center gap-2 mr-6 md:mr-0 shrink-0">
        <span className="text-blue-400">Fizzo</span> <span className="hidden md:inline">Manager</span>
      </div>
      <div className="flex md:flex-col gap-2 flex-1 w-full justify-start md:justify-start">
      {links.map(link => {
        const Icon = link.icon;
        const isActive = location.pathname === link.to;
        return (
          <Link
            key={link.to}
            to={link.to}
            className={`flex items-center gap-2 md:gap-3 px-3 py-2 md:px-4 md:py-3 rounded-xl transition-colors shrink-0 ${
              isActive ? "bg-blue-600 text-white" : "text-slate-400 hover:bg-slate-800 hover:text-white"
            }`}
          >
            <Icon size={20} />
            <span className="font-medium hidden md:block">{link.label}</span>
          </Link>
        );
      })}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <div className="flex flex-col md:flex-row min-h-screen bg-slate-50 font-sans text-slate-900">
        <Sidebar />
        <main className="flex-1 overflow-y-auto p-4 md:p-8">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/import" element={<ImportNovel />} />
            <Route path="/queue" element={<Queue />} />
            <Route path="/logs" element={<Logs />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
