/** Send one file to the server's inbox in chunks, from the browser. Same contract as Il Carico. */
const CHUNK_BYTES = 5 * 1024 * 1024;
const CHUNK_RETRIES = 4;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function reason(res: Response, fallback: string): Promise<string> {
    return (await res.json().catch(() => null))?.error ?? fallback;
}

export async function uploadFile(file: File, kind: string, onSent: (bytes: number) => void, signal?: AbortSignal): Promise<string> {
    const opened = await fetch("/api/media/uploads", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal,
        body: JSON.stringify({ filename: file.name, kind, size: file.size }),
    });
    if (!opened.ok) throw new Error(await reason(opened, "Caricamento rifiutato"));
    const id = (await opened.json()).upload.id as string;
    try {
        for (let index = 0; index * CHUNK_BYTES < file.size; index += 1) {
            const from = index * CHUNK_BYTES;
            const to = Math.min(from + CHUNK_BYTES, file.size);
            for (let attempt = 0, wait = 1000; ; attempt += 1, wait *= 2) {
                let refused: string | null = null;
                try {
                    const res = await fetch(`/api/media/uploads/${id}?index=${index}`, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: file.slice(from, to), signal });
                    if (res.ok) break;
                    // A refusal will not heal by asking again; only transport trouble will.
                    if (res.status < 500) refused = await reason(res, "Caricamento rifiutato");
                } catch (err) {
                    if (signal?.aborted || attempt >= CHUNK_RETRIES) throw err;
                }
                if (refused) throw new Error(refused);
                if (attempt >= CHUNK_RETRIES) throw new Error("La connessione non regge: riprova.");
                await sleep(wait);
            }
            onSent(to);
        }
        const done = await fetch(`/api/media/uploads/${id}`, { method: "POST", signal });
        if (!done.ok) throw new Error(await reason(done, "Il file non si è ricomposto"));
        return id;
    } catch (err) {
        await fetch(`/api/media/uploads/${id}`, { method: "DELETE" }).catch(() => undefined);
        throw err;
    }
}
