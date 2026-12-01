"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { uploadFile } from "../../lib/media/client-upload";

/**
 * Posts — the social media manager brings a post made with her own tools. The
 * server prepares the files, writes the row and asks the house for its
 * check; JJ approves it in Il Cancello like any other. Nothing here
 * publishes anything.
 */

const section = "paper mb-5 border border-paper-edge p-5 text-[14px] leading-relaxed text-paper-foreground";
const h2 = "column-label column-label-paper mb-2";
const onPaper = { color: "var(--paper-fg)", borderColor: "var(--paper-edge)" };
const field = "mt-1 w-full border border-paper-edge bg-transparent px-3 py-2 text-[14px] text-paper-foreground";
const TYPES = [["Static", "Immagine"], ["Carousel", "Carosello"], ["Reel", "Reel"]] as const;
const CHANNELS = ["Instagram", "Facebook"] as const;
const ACCEPT = "image/jpeg,image/png,image/webp,video/mp4,video/quicktime";
const CAPTION_MAX = 1900;

interface Sub {
    id: string; title: string; contentType: string; channels: string[]; caption: string; hashtags: string; date: string | null;
    createdAt: string; state: string; error: string | null; name: string; withdrawable: boolean; status: string | null; notes: string; unreadable: boolean;
    files: { name: string; kind: "image" | "video"; bytes: number }[];
}
interface Pick { key: string; file: File; url: string; uploadId?: string }

function where(s: Sub): string {
    if (s.state === "withdrawn") return "Ritirato";
    if (s.state === "failed") return "Da ricaricare";
    if (s.state === "processing") return "In preparazione sul server";
    if (s.unreadable) return "Nel calendario (stato non leggibile ora)";
    switch (s.status) {
        case "Draft": return /· JJ · sent back\]/.test(s.notes) ? "Rimandato da JJ" : "Nel calendario · controllo della casa";
        case "In Production": return "In lavorazione nella casa";
        case "Review": return "In attesa di JJ";
        case "Approved": return "Approvato da JJ";
        case "Scheduled": return "Programmato";
        case "Published": return "Pubblicato";
        case "Blocked": return "Rifiutato da JJ";
        case "Archived": case "Deleted": return "Chiuso da JJ";
        default: return "Nel calendario";
    }
}

const fileUrl = (id: string, name: string) => `/api/social/submissions/file?id=${id}&name=${name}`;

function Card({ s, onWithdraw, busy }: { s: Sub; onWithdraw: (id: string) => void; busy: boolean }) {
    return (
        <article className="border-t border-paper-edge py-4 first:border-t-0 first:pt-0">
            <header className="flex flex-wrap items-baseline justify-between gap-2">
                <strong>{s.title}</strong>
                <span className="text-[13px] text-paper-foreground-soft">{where(s)}</span>
            </header>
            <p className="text-[13px] text-paper-foreground-soft">
                {TYPES.find(([t]) => t === s.contentType)?.[1] ?? s.contentType} · {s.channels.join(", ")} · {s.date ? `per il ${s.date.split("-").reverse().join("/")}` : "data da decidere"} · proposto il {new Date(s.createdAt).toLocaleDateString("it-IT")}
            </p>
            {s.error && <p className="mt-2" role="alert">{s.error}</p>}
            {s.files.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-3">
                    {s.files.map((f) => (
                        <li key={f.name} className="text-[13px]">
                            {f.kind === "image"
                                // eslint-disable-next-line @next/next/no-img-element
                                ? <img src={fileUrl(s.id, f.name)} alt="" loading="lazy" className="mb-1 h-28 w-auto border border-paper-edge" />
                                : <video src={fileUrl(s.id, f.name)} controls preload="none" playsInline className="mb-1 h-40 w-auto border border-paper-edge" />}
                            <a className="underline" href={`${fileUrl(s.id, f.name)}&download=1`} download>Scarica {f.name}</a>
                        </li>
                    ))}
                </ul>
            )}
            <details className="mt-2"><summary className="cursor-pointer">Testo</summary><p className="mt-1 whitespace-pre-wrap">{[s.caption, s.hashtags].filter(Boolean).join("\n\n")}</p></details>
            {s.notes && <details className="mt-2" open><summary className="cursor-pointer">Note su questo post</summary><pre className="mt-1 whitespace-pre-wrap font-sans text-[13px]">{s.notes}</pre></details>}
            {s.withdrawable && (
                <button type="button" className="act-quiet mt-3" style={onPaper} disabled={busy}
                    onClick={() => window.confirm("Ritirare questo post? Non arriverà alla casa.") && onWithdraw(s.id)}>Ritira</button>
            )}
        </article>
    );
}

export default function PostsPage() {
    const [subs, setSubs] = useState<Sub[] | null>(null);
    const [loadError, setLoadError] = useState("");
    const [picks, setPicks] = useState<Pick[]>([]);
    const [title, setTitle] = useState("");
    const [type, setType] = useState<string>("Static");
    const [channels, setChannels] = useState<string[]>(["Instagram"]);
    const [caption, setCaption] = useState("");
    const [hashtags, setHashtags] = useState("");
    const [date, setDate] = useState("");
    const [note, setNote] = useState("");
    const [noPatient, setNoPatient] = useState(false);
    const [progress, setProgress] = useState<string | null>(null);
    const [message, setMessage] = useState<{ bad: boolean; text: string } | null>(null);
    const input = useRef<HTMLInputElement>(null);
    const busy = progress !== null;

    const load = useCallback(async () => {
        try {
            const res = await fetch("/api/social/submissions", { cache: "no-store" });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) { setLoadError(json.error || `Caricamento non riuscito (${res.status})`); return; }
            setLoadError(""); setSubs(json.submissions);
        } catch { setLoadError("Non riesco a raggiungere il cockpit."); }
    }, []);
    useEffect(() => {
        void load();
        const t = setInterval(() => { if (!document.hidden) void load(); }, 60_000);
        return () => clearInterval(t);
    }, [load]);
    // Leaving mid-upload loses the form: ask first.
    useEffect(() => {
        if (!busy) return;
        const ask = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener("beforeunload", ask);
        return () => window.removeEventListener("beforeunload", ask);
    }, [busy]);

    const add = (list: FileList | null) => {
        if (!list) return;
        const files = Array.from(list);
        setPicks((now) => [...now, ...files.map((file) => ({ key: crypto.randomUUID(), file, url: URL.createObjectURL(file) }))]);
        if (input.current) input.current.value = "";
    };
    const drop = (key: string) => setPicks((now) => {
        const gone = now.find((p) => p.key === key);
        if (gone) URL.revokeObjectURL(gone.url);
        return now.filter((p) => p.key !== key);
    });
    const move = (i: number, by: number) => setPicks((now) => {
        const next = [...now];
        const [p] = next.splice(i, 1);
        next.splice(i + by, 0, p);
        return next;
    });

    const videos = picks.filter((p) => p.file.type.startsWith("video/")).length;
    const filesProblem = type === "Reel" ? (picks.length === 1 && videos === 1 ? null : "Un reel ha un solo video.")
        : type === "Carousel" ? (videos === 0 && picks.length >= 2 && picks.length <= 10 ? null : "Un carosello ha da 2 a 10 immagini.")
            : (picks.length === 1 && videos === 0 ? null : "Un post immagine ha una sola immagine.");
    const ready = !busy && !filesProblem && title.trim().length >= 3 && caption.trim() && caption.trim().length <= CAPTION_MAX && channels.length > 0 && noPatient;

    async function send() {
        setMessage(null);
        // Busy before the first chunk: a second click would propose the post twice.
        setProgress("Preparo i file…");
        try {
            const done = [...picks];
            for (const [i, p] of done.entries()) {
                if (p.uploadId) continue; // sent by an earlier try
                const uploadId = await uploadFile(p.file, "post", (bytes) =>
                    setProgress(`File ${i + 1} di ${done.length}: ${Math.round((bytes / p.file.size) * 100)}%`));
                done[i] = { ...p, uploadId };
                setPicks((now) => now.map((x) => (x.key === p.key ? { ...x, uploadId } : x)));
            }
            setProgress("Salvo il post…");
            const res = await fetch("/api/social/submissions", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ act: "propose", title, contentType: type, channels, caption, hashtags, date, note, noPatient, uploadIds: done.map((p) => p.uploadId) }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(json.error || "Non salvato. Riprova.");
            for (const p of picks) URL.revokeObjectURL(p.url);
            setPicks([]); setTitle(""); setCaption(""); setHashtags(""); setDate(""); setNote(""); setNoPatient(false);
            setMessage({ bad: false, text: "Proposto. Il server prepara i file, la casa fa il controllo e poi passa a JJ." });
            await load();
        } catch (err) {
            setMessage({ bad: true, text: err instanceof TypeError ? "La connessione è caduta: riprova, i file già saliti restano." : (err as Error).message });
        } finally { setProgress(null); }
    }

    async function withdraw(id: string) {
        setProgress("Ritiro…");
        try {
            const res = await fetch("/api/social/submissions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ act: "withdraw", id }) });
            const json = await res.json().catch(() => ({}));
            setMessage(res.ok ? { bad: false, text: "Ritirato." } : { bad: true, text: json.error || "Non ritirato." });
            await load();
        } catch { setMessage({ bad: true, text: "Non riesco a raggiungere il cockpit." }); } finally { setProgress(null); }
    }

    return (
        <div className="mx-auto max-w-3xl p-8 max-sm:p-4">
            <header className="page-header"><div>
                <h1 className="page-title">Proponi un post</h1>
                <p className="page-subtitle">Il tuo lavoro finito, fatto con i tuoi strumenti. Da qui non si pubblica niente: prima il controllo della casa, poi JJ.</p>
            </div></header>

            <section className={section}>
                <h2 className={h2}>Nuovo</h2>
                <fieldset disabled={busy} className="space-y-4">
                    <div role="radiogroup" aria-label="Tipo di post" className="flex flex-wrap gap-4">
                        {TYPES.map(([id, label]) => <label key={id}><input type="radio" name="type" checked={type === id} onChange={() => setType(id)} /> {label}</label>)}
                    </div>
                    <div>
                        <label className="block">File <span className="text-paper-foreground-soft">(JPG, PNG, WebP; MP4 o MOV per il reel)</span>
                            <input ref={input} type="file" accept={ACCEPT} multiple={type === "Carousel"} onChange={(e) => add(e.target.files)} className={field} />
                        </label>
                        {picks.length > 0 && (
                            <ol className="mt-3 space-y-2">
                                {picks.map((p, i) => (
                                    <li key={p.key} className="flex flex-wrap items-center gap-3 text-[13px]">
                                        {p.file.type.startsWith("image/")
                                            // eslint-disable-next-line @next/next/no-img-element
                                            ? <img src={p.url} alt="" className="h-16 w-16 border border-paper-edge object-cover" />
                                            : <video src={p.url} muted preload="metadata" className="h-16 w-16 border border-paper-edge object-cover" />}
                                        <span className="min-w-0 flex-1 truncate">{i + 1}. {p.file.name}{p.uploadId ? " · salito" : ""}</span>
                                        {picks.length > 1 && <>
                                            <button type="button" className="act-quiet" style={onPaper} aria-label={`Sposta prima ${p.file.name}`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                                            <button type="button" className="act-quiet" style={onPaper} aria-label={`Sposta dopo ${p.file.name}`} disabled={i === picks.length - 1} onClick={() => move(i, 1)}>↓</button>
                                        </>}
                                        <button type="button" className="act-quiet" style={onPaper} aria-label={`Togli ${p.file.name}`} onClick={() => drop(p.key)}>Togli</button>
                                    </li>
                                ))}
                            </ol>
                        )}
                        {picks.length > 0 && filesProblem && <p className="mt-2 text-[13px]" role="note">{filesProblem}</p>}
                    </div>
                    <label className="block">Titolo interno<input className={field} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></label>
                    <div className="flex flex-wrap gap-4" role="group" aria-label="Canali">
                        {CHANNELS.map((c) => <label key={c}><input type="checkbox" checked={channels.includes(c)} onChange={(e) => setChannels(e.target.checked ? [...channels, c] : channels.filter((x) => x !== c))} /> {c}</label>)}
                    </div>
                    <label className="block">Didascalia, in inglese <span className="text-paper-foreground-soft">({caption.trim().length}/{CAPTION_MAX})</span>
                        <textarea className={field} rows={7} value={caption} onChange={(e) => setCaption(e.target.value)} /></label>
                    <label className="block">Hashtag<input className={field} value={hashtags} maxLength={400} onChange={(e) => setHashtags(e.target.value)} placeholder="#menshealth #urology" /></label>
                    <label className="block">Data proposta (decide JJ)<input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} /></label>
                    <label className="block">Nota per JJ e il team<input className={field} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></label>
                    <label className="flex gap-2"><input type="checkbox" checked={noPatient} onChange={(e) => setNoPatient(e.target.checked)} /><span>Nessun paziente compare o è riconoscibile, nelle immagini, nell&apos;audio o nel testo.</span></label>
                    <button type="button" className="act-quiet" style={onPaper} disabled={!ready} onClick={() => void send()}>Proponi a JJ</button>
                </fieldset>
                {progress && <p className="mt-3" role="status">{progress} Tieni aperta la pagina.</p>}
                {message && <p className="mt-3" role={message.bad ? "alert" : "status"}>{message.text}</p>}
                <p className="mt-3 text-[13px] text-paper-foreground-soft">TikTok non passa da qui: si pubblica dal tuo accesso, dopo il sì di JJ.</p>
            </section>

            <section className={section}>
                <h2 className={h2}>I post proposti</h2>
                {loadError ? <p role="alert">{loadError}</p> : subs === null ? <p>Apro…</p> : subs.length === 0 ? <p>Ancora nessuno.</p>
                    : subs.map((s) => <Card key={s.id} s={s} onWithdraw={(id) => void withdraw(id)} busy={busy} />)}
            </section>
        </div>
    );
}
