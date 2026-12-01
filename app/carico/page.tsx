"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Icon, PageHead } from "../../components/Ui";
import { useSession } from "next-auth/react";

/**
 * Il Carico — depositare materiale dal telefono, direttamente sul server.
 *
 * JJ gira una clip in clinica e la carica da qui: il file va sul VPS senza
 * passare dal Mac (è la connessione del Mac a far cadere i run notturni).
 * L'upload è a pezzi e riprendibile, perché su 4G un file da mezzo giga in
 * una sola richiesta non è un progetto, è una speranza.
 *
 * Qui si deposita soltanto. Nessuna pubblicazione: il materiale entra in
 * inbox, il worker lo lavora, e i cancelli restano dove sono — con te.
 */

const CHUNK_BYTES = 5 * 1024 * 1024;
const CHUNK_RETRIES = 4;

const KINDS = [
    { id: "dual-roll", label: "Due riprese insieme (Titti)" },
    { id: "talking-head", label: "Parlato in camera (Greta)" },
    { id: "b-roll", label: "Immagini di contorno" },
    { id: "voce", label: "Voce o audio" },
    { id: "altro", label: "Altro" },
] as const;

interface Manifest {
    id: string;
    filename: string;
    storedAs: string;
    kind: string;
    note: string;
    operator: string;
    declaredBytes: number;
    receivedBytes: number;
    status: string;
    createdAt: string;
    completedAt: string | null;
}

/** What the worker made of a deposit — read-only, it runs on the server. */
interface Job {
    id: string;
    status: "running" | "ready" | "failed";
    error?: string;
    outputs: { role: string; bytes: number }[];
    notes?: string[];
    probe?: { durationSeconds: number };
}

/** Output roles in the operator's language, not the worker's. */
const OUTPUT_LABELS: Record<string, string> = {
    "roll-a": "roll A",
    "roll-b": "roll B",
    poster: "fermo immagine",
    audio: "audio",
    "transcript-srt": "sottotitoli",
    "transcript-txt": "trascrizione",
};

type Phase = "idle" | "uploading" | "assembling" | "done" | "error" | "paused";

function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    const units = ["KB", "MB", "GB", "TB"];
    let value = bytes / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit += 1;
    }
    return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function formatWhen(iso: string | null): string {
    if (!iso) return "—";
    return new Date(iso).toLocaleString("it-IT", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * What the worker did with a deposit. Absent while the timer has not yet
 * come round to it — silence here means "not yet", never "lost".
 */
function WorkerLine({ job }: { job: Job | undefined }) {
    if (!job) {
        return (
            <div className="mt-0.5 text-soft">
                in attesa del server
            </div>
        );
    }
    if (job.status === "running") {
        return <div className="mt-0.5 text-soft">in lavorazione</div>;
    }
    if (job.status === "failed") {
        return (
            <div className="mt-0.5 font-semibold text-alarm" title={job.error}>
                lavorazione fallita
            </div>
        );
    }

    const made = job.outputs.map((o) => OUTPUT_LABELS[o.role] ?? o.role).join(", ");
    return (
        <div className="mt-0.5 text-soft">
            lavorato{made ? `: ${made}` : ""}
            {job.notes?.length ? `, ${job.notes.join(", ")}` : ""}
        </div>
    );
}

export default function CaricoPage() {
    // Italian for everyone (JJ, 27/11/2026): the house's register for JJ,
    // plain words for the social media manager.
    const { data: session } = useSession();
    const isSocial = session?.user?.role === "social";
    const tr = (jj: string, social: string) => (isSocial ? social : jj);
    const [file, setFile] = useState<File | null>(null);
    const [kind, setKind] = useState<string>("talking-head");
    const [note, setNote] = useState("");
    const [phase, setPhase] = useState<Phase>("idle");
    const [sent, setSent] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [inbox, setInbox] = useState<Manifest[]>([]);
    const [jobs, setJobs] = useState<Record<string, Job>>({});

    /** Kept across a pause so "Riprendi" resumes instead of restarting. */
    const uploadId = useRef<string | null>(null);
    const cancelled = useRef(false);
    const fileInput = useRef<HTMLInputElement>(null);

    const loadInbox = useCallback(async () => {
        try {
            const res = await fetch("/api/media/uploads");
            if (res.ok) setInbox(((await res.json()).uploads ?? []).filter((m: Manifest) => m.kind !== "post"));
        } catch {
            /* the inbox listing is informational — never block the upload */
        }
        try {
            const res = await fetch("/api/media/jobs");
            if (res.ok) {
                const list: Job[] = (await res.json()).jobs ?? [];
                setJobs(Object.fromEntries(list.map((job) => [job.id, job])));
            }
        } catch {
            /* same: what the worker made of it is never load-bearing here */
        }
    }, []);

    useEffect(() => {
        void loadInbox();
        // The worker runs on its own timer; poll so a deposit stops reading
        // "in lavorazione" without JJ having to reload the room. A hidden tab
        // skips the tick and catches up the moment it comes back.
        const tick = setInterval(() => {
            if (!document.hidden) void loadInbox();
        }, 60_000);
        const onVisible = () => {
            if (!document.hidden) void loadInbox();
        };
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            clearInterval(tick);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [loadInbox]);

    function reset() {
        uploadId.current = null;
        cancelled.current = false;
        setFile(null);
        setNote("");
        setSent(0);
        setPhase("idle");
        setError(null);
        if (fileInput.current) fileInput.current.value = "";
    }

    /** One chunk, with backoff — a lift dropping to 3G is not a failure. */
    async function putChunk(id: string, index: number, blob: Blob): Promise<void> {
        let wait = 1000;
        for (let attempt = 0; attempt <= CHUNK_RETRIES; attempt += 1) {
            if (cancelled.current) throw new Error("interrotto");
            try {
                const res = await fetch(`/api/media/uploads/${id}?index=${index}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/octet-stream" },
                    body: blob,
                });
                if (res.ok) return;
                // A rejection on our terms (too large, wrong state) will not
                // heal by retrying; only transport trouble will.
                if (res.status < 500) throw new Error((await res.json()).error ?? "Chunk rifiutato");
            } catch (err) {
                if (attempt === CHUNK_RETRIES || cancelled.current) throw err;
            }
            await sleep(wait);
            wait *= 2;
        }
    }

    async function start(resuming = false) {
        if (!file) return;
        cancelled.current = false;
        setError(null);
        setPhase("uploading");

        try {
            // Open the upload, or pick up the one we already opened.
            let id = uploadId.current;
            let firstChunk = 0;

            if (!id) {
                const res = await fetch("/api/media/uploads", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        filename: file.name,
                        kind,
                        note,
                        size: file.size,
                    }),
                });
                if (!res.ok) throw new Error((await res.json()).error ?? "Apertura rifiutata");
                id = (await res.json()).upload.id as string;
                uploadId.current = id;
            } else if (resuming) {
                // Ask the server where it actually stopped — chunks are
                // uniform and sequential, so bytes divide cleanly into an index.
                const res = await fetch(`/api/media/uploads/${id}`);
                if (res.ok) {
                    const received = (await res.json()).upload.receivedBytes as number;
                    firstChunk = Math.floor(received / CHUNK_BYTES);
                    setSent(firstChunk * CHUNK_BYTES);
                }
            }

            const total = Math.ceil(file.size / CHUNK_BYTES);
            for (let index = firstChunk; index < total; index += 1) {
                if (cancelled.current) {
                    setPhase("paused");
                    return;
                }
                const from = index * CHUNK_BYTES;
                const to = Math.min(from + CHUNK_BYTES, file.size);
                await putChunk(id, index, file.slice(from, to));
                setSent(to);
            }

            setPhase("assembling");
            const done = await fetch(`/api/media/uploads/${id}`, { method: "POST" });
            if (!done.ok) throw new Error((await done.json()).error ?? "Assemblaggio fallito");

            setPhase("done");
            uploadId.current = null;
            await loadInbox();
        } catch (err) {
            if (cancelled.current) {
                setPhase("paused");
                return;
            }
            setError(err instanceof Error ? err.message : String(err));
            setPhase("error");
        }
    }

    async function abandon() {
        cancelled.current = true;
        const id = uploadId.current;
        if (id) await fetch(`/api/media/uploads/${id}`, { method: "DELETE" }).catch(() => {});
        reset();
    }

    const pct = file && file.size > 0 ? Math.min(100, Math.round((sent / file.size) * 100)) : 0;
    const busy = phase === "uploading" || phase === "assembling";

    return (
        <div className="pb-12">
            <PageHead
                title={tr("Il Carico", "Carica media")}
                lead={tr("Il girato, dal telefono al server. Se la linea cade riprende da dove era. Da qui non si pubblica niente.",
                    "Il girato da montare, dal telefono al server. Se la linea cade riprende da dove era. Un post già finito va invece in «Proponi». Da qui non si pubblica niente.")}
            />
            <section className="field-rose px-10 py-9 max-sm:px-5 max-sm:py-7" aria-label={tr("Nuovo deposito", "Nuovo caricamento")}>
                <div className="max-w-3xl space-y-6">
                    <div>
                        <label className="choice">
                            <Icon name="plus" /> {file ? "Cambia file" : "Scegli un video o un audio"}
                            <input
                                ref={fileInput}
                                type="file"
                                accept="video/*,audio/*"
                                disabled={busy}
                                onChange={(e) => {
                                    setFile(e.target.files?.[0] ?? null);
                                    uploadId.current = null;
                                    setSent(0);
                                    setPhase("idle");
                                    setError(null);
                                }}
                            />
                        </label>
                        {file && <p className="mt-2 break-words">{file.name}, {formatBytes(file.size)}</p>}
                    </div>

                    <div className="grid grid-cols-2 gap-5 max-sm:grid-cols-1">
                        <label className="label">Che materiale è
                            <select value={kind} onChange={(e) => setKind(e.target.value)} disabled={busy} className="field mt-1.5 font-normal">
                                {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                            </select>
                        </label>
                        <label className="label">{tr("Nota per chi lo lavora", "Nota per chi lo monta")}
                            <input value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} placeholder="Seconda ripresa, taglia i primi 4 secondi" className="field mt-1.5 font-normal" />
                        </label>
                    </div>

                    {(busy || phase === "paused") && (
                        <div>
                            <p className="mb-1.5 flex flex-wrap justify-between gap-x-4 font-semibold">
                                <span>{phase === "assembling" ? "Ricompongo il file sul server" : phase === "paused" ? "In pausa" : "Sto caricando"}</span>
                                <span className="tabular">{formatBytes(sent)} di {file ? formatBytes(file.size) : "?"}, {pct}%</span>
                            </p>
                            <div className="h-3 w-full overflow-hidden rounded-full bg-white" role="progressbar" aria-label="Caricamento" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                                <div className="h-full bg-ink transition-[width] duration-200" style={{ width: `${pct}%` }} />
                            </div>
                        </div>
                    )}

                    {phase === "done" && <p className="notice notice-ok" role="status">{tr("Depositato. Il server lo prende da lì.", "Caricato. Il server lo prende da lì.")}</p>}
                    {error && (
                        <p className="notice" role="alert">
                            {error}
                            {uploadId.current && tr(". I pezzi già saliti restano, puoi riprendere.", ". I pezzi già inviati restano; puoi riprendere.")}
                        </p>
                    )}

                    <div className="flex flex-wrap items-center gap-3">
                        {phase === "done" ? (
                            <button onClick={reset} className="act-outline" type="button">{tr("Deposita un altro", "Carica un altro")}</button>
                        ) : (
                            <button onClick={() => void start(phase === "paused" || phase === "error")} disabled={!file || busy} className="act-primary min-h-14 px-8" type="button">
                                {phase === "uploading" ? "Carico…"
                                    : phase === "assembling" ? "Ricompongo…"
                                    : phase === "paused" || phase === "error" ? "Riprendi"
                                    : tr("Deposita", "Carica")}
                            </button>
                        )}
                        {busy && <button onClick={() => { cancelled.current = true; }} className="act-outline" type="button">Pausa</button>}
                        {(phase === "paused" || phase === "error") && <button onClick={() => void abandon()} className="act-text" type="button">Abbandona</button>}
                    </div>
                </div>
            </section>

            <section className="max-w-4xl px-10 pt-8 max-sm:px-5">
                <h2 className="document-title text-[1.75rem]">{inbox.length === 0 ? "Niente sul server, per ora" : "Sul server"}</h2>
                <ul className="mt-2">
                    {inbox.map((m) => (
                        <li key={m.id} className="flex items-baseline justify-between gap-4 border-t border-line py-3 max-sm:flex-col max-sm:gap-0">
                            <div className="min-w-0">
                                <p className="truncate font-semibold">{m.filename}</p>
                                <p className="text-soft">{KINDS.find((k) => k.id === m.kind)?.label ?? m.kind}, {formatBytes(m.declaredBytes)}, {formatWhen(m.completedAt)}</p>
                                {m.note && <p>{m.note}</p>}
                                <WorkerLine job={jobs[m.id]} />
                            </div>
                            <span className="flex-none font-semibold">{m.status === "ready" ? "pronto" : m.status}</span>
                        </li>
                    ))}
                </ul>
            </section>
        </div>
    );
}
