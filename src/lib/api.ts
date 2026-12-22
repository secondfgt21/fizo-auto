async function safeFetchJson<T>(url: string, options?: RequestInit, fallback: T = [] as any): Promise<T> {
    try {
        const res = await fetch(url, options);
        if (!res.ok) {
            console.warn(`Fetch to ${url} failed with status: ${res.status}`);
            return fallback;
        }
        const contentType = res.headers.get("content-type");
        if (contentType && contentType.includes("application/json")) {
            return await res.json();
        }
        return fallback;
    } catch (e) {
        console.warn(`Failed to fetch or parse JSON from ${url}:`, e);
        return fallback;
    }
}

export const api = {
    async getNovels() {
        return safeFetchJson<any[]>("/api/novels", undefined, []);
    },
    async scanZip(file: File) {
        const formData = new FormData();
        formData.append("file", file);
        
        const res = await fetch("/api/import/scan", {
            method: "POST",
            body: formData
        });
        const contentType = res.headers.get("content-type");
        if (res.ok && contentType && contentType.includes("application/json")) {
            return await res.json();
        }
        let errMsg = "Failed to scan ZIP";
        try {
            if (contentType && contentType.includes("application/json")) {
                const data = await res.json();
                errMsg = data.error || errMsg;
            } else {
                const text = await res.text();
                if (text && text.length < 200) errMsg = text;
            }
        } catch {}
        throw new Error(errMsg);
    },
    async confirmImport(data: any) {
        const res = await fetch("/api/import/confirm", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data)
        });
        const contentType = res.headers.get("content-type");
        if (res.ok && contentType && contentType.includes("application/json")) {
            return await res.json();
        }
        let errMsg = "Failed to confirm import";
        try {
            if (contentType && contentType.includes("application/json")) {
                const json = await res.json();
                errMsg = json.error || errMsg;
            } else {
                const text = await res.text();
                if (text && text.length < 200) errMsg = text;
            }
        } catch {}
        throw new Error(errMsg);
    },
    async configureNovel(id: number, config: any) {
        return safeFetchJson<{ success: boolean; error?: string }>(`/api/novels/${id}/config`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(config)
        }, { success: false });
    },
    async deleteNovel(id: number) {
        return safeFetchJson<{ success: boolean; error?: string }>(`/api/novels/${id}`, {
            method: "DELETE"
        }, { success: false });
    },
    async startQueue(id: number) {
        return safeFetchJson<{ success: boolean }>(`/api/queue/start`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id })
        }, { success: false });
    },
    async pauseQueue(id: number) {
        return safeFetchJson<{ success: boolean }>(`/api/queue/pause`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id })
        }, { success: false });
    },
    async getLogs(novelId?: number) {
        const url = novelId ? `/api/logs?novel_id=${novelId}` : "/api/logs";
        return safeFetchJson<any[]>(url, undefined, []);
    },
    async testConnection(novel_url: string) {
        return safeFetchJson<any>("/api/fizzo/test", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ novel_url })
        }, { success: false, error: "Server connection timeout" });
    },
    async fizzoLogin() {
        return safeFetchJson<any>("/api/fizzo/login", { method: "POST" }, { success: false });
    },
    async getDebugState() {
        return safeFetchJson<any>("/api/debug", undefined, null);
    },
    async setDeveloperMode(isDeveloperMode: boolean) {
        return safeFetchJson<any>("/api/debug/mode", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ isDeveloperMode })
        }, { success: false });
    }
};
