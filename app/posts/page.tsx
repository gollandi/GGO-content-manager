"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { Icon } from "../../components/Ui";
import AskAgents from "../../components/social/AskAgents";
import { uploadFile } from "../../lib/media/client-upload";
import { eventWhen, readHistory } from "../../lib/cancello/history";
import { comingDays, slotIsPast } from "../../lib/social/calendar-days";
import { dayLabel, sentBackByJJ, submissionState, TYPE_LABEL, waitingForCorrection, type SubmissionView } from "../../lib/social/submission-state";

/**
 * Posts — the social media manager brings a post made with their own tools.
 * The server prepares the files, writes the row and asks the house for its
 * check; JJ approves it in Il Cancello like any other. Nothing here
 * publishes anything.
 *
 * Left, the post being prepared; right, how it will look. Their earlier posts
 * live under their own heading, not under the form.
 */

const TYPES = [["Static", "Immagine"], ["Carousel", "Carosello"], ["Reel", "Reel"]] as const;
const CHANNELS = ["Instagram", "Facebook"] as const;
const ACCEPT = "image/jpeg,image/png,image/webp,video/mp4,video/quicktime";
const CAPTION_MAX = 1900;

type Sub = SubmissionView;
interface Pick { key: string; file: File; url: string; uploadId?: string }

const fileUrl = (id: string, name: string) => `/api/social/submissions/file?id=${id}&name=${name}`;

function Card({ s, waiting, reader, onWithdraw, onCorrect, busy }: {
    s: Sub; waiting: boolean; reader: boolean; onWithdraw: (id: string) => void; onCorrect: (s: Sub) => void; busy: boolean;
}) {
    const [asking, setAsking] = useState(false);
    // Read only when opened: a list of thirty posts must not ask the board thirty times.
    const [agents, setAgents] = useState(false);
    const back = sentBackByJJ(s);
    const { events } = readHistory(s.notes);
    return (
        <article className={`border-t border-line py-6 ${waiting ? "field-sun -mx-10 px-10 max-sm:-mx-5 max-sm:px-5" : ""}`}>
            <header className="flex flex-wrap items-baseline justify-between gap-x-4">
                <h3 className="text-[1.25rem] font-bold tracking-[-0.015em]">{s.title}</h3>
                <p className="font-semibold">{back && !waiting && !reader ? "Rimandato, riproposto" : submissionState(s)}</p>
            </header>
            <p className="text-soft">
                {TYPE_LABEL[s.contentType] ?? s.contentType}, {s.channels.join(" e ")}. {s.date ? `Per ${dayLabel(s.date)}` : "Data da decidere"}, proposto {dayLabel(s.createdAt)}.
            </p>
            {s.error && <p className="notice mt-3" role="alert">{s.error}</p>}
            {s.files.length > 0 && (
                <ul className="mt-4 flex gap-3 overflow-x-auto pb-1">
                    {s.files.map((f) => (
                        <li key={f.name} className="flex-none">
                            {f.kind === "image"
                                // eslint-disable-next-line @next/next/no-img-element
                                ? <img src={fileUrl(s.id, f.name)} alt="" loading="lazy" className="h-32 w-auto bg-neutral" />
                                : <video src={fileUrl(s.id, f.name)} controls preload="none" playsInline className="h-40 w-auto bg-ink" />}
                            <a className="inline-flex min-h-9 items-center underline" href={`${fileUrl(s.id, f.name)}&download=1`} download aria-label={`Scarica ${f.name}`}>Scarica</a>
                        </li>
                    ))}
                </ul>
            )}
            {events.length > 0 && (
                <div className="mt-4">
                    <h4 className="font-bold">Che cosa è successo</h4>
                    <ol className="mt-1 space-y-2">
                        {events.map((e, i) => (
                            <li key={i}><strong>{e.by}</strong> {e.what}, <time className="text-soft" dateTime={e.at}>{eventWhen(e.at)}</time>{e.text && <span className="block max-w-[65ch]">{e.text}</span>}</li>
                        ))}
                    </ol>
                </div>
            )}
            <details className="mt-2"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">Il testo</summary><p className="max-w-[65ch] whitespace-pre-wrap">{[s.caption, s.hashtags].filter(Boolean).join("\n\n")}</p></details>
            {back && !reader && <button type="button" className={`mt-3 ${waiting ? "act-primary" : "act-quiet"}`} disabled={busy} onClick={() => onCorrect(s)}>Correggi e riproponi</button>}
            {!reader && s.state === "registered" && !["Published", "Archived", "Deleted"].includes(s.status ?? "") && (
                <details className="mt-2" onToggle={(e) => { if (e.currentTarget.open) setAgents(true); }}>
                    <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Gli agenti su questo post</summary>
                    {agents && <AskAgents post={{ title: s.title, line: [s.channels.join(", "), dayLabel(s.date)].filter(Boolean).join(", "), ref: `submission:${s.id}` }} />}
                </details>
            )}
            {s.withdrawable && !reader && (asking ? (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                    <p className="font-semibold">Ritirare questo post? Non arriverà alla casa.</p>
                    <button type="button" className="act-outline" disabled={busy} onClick={() => onWithdraw(s.id)}>Sì, ritira</button>
                    <button type="button" className="act-text" onClick={() => setAsking(false)}>Annulla</button>
                </div>
            ) : (
                <button type="button" className="act-quiet mt-3" disabled={busy} onClick={() => setAsking(true)}>Ritira…</button>
            ))}
        </article>
    );
}

/** The next two weeks: a day with nothing on it is offered, a busy one says what is there. */
function FreeDays({ value, onPick, mine }: { value: string; onPick: (iso: string) => void; mine: Sub[] }) {
    const [rows, setRows] = useState<{ title: string; date: string | null }[] | null>(null);
    useEffect(() => {
        let gone = false;
        fetch("/api/review-dashboard/state", { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => { if (!gone && Array.isArray(j?.calendar)) setRows(j.calendar); })
            .catch(() => undefined);
        return () => { gone = true; };
    }, []);
    // Without the calendar no day can be called free: only the date field stays.
    if (!rows) return null;
    return (
        <>
        <ol className="mt-2 grid grid-cols-7 gap-1.5 max-sm:grid-cols-4" aria-label="I prossimi quattordici giorni">
            {comingDays([
                ...rows,
                // The calendar does not list a post still being prepared or just
                // approved: the collaborator's own are known from here.
                ...mine.filter((s) => s.date && !["withdrawn", "failed"].includes(s.state) && !["Blocked", "Archived", "Deleted"].includes(s.status ?? "") && !sentBackByJJ(s) && !rows.some((r) => r.title === s.title)),
            ]).map((d) => {
                const on = value === d.iso;
                const what = d.posts.length === 0 ? "libero" : d.posts.length === 1 ? "un post" : `${d.posts.length} post`;
                return (
                    <li key={d.iso}>
                        <button
                            type="button"
                            aria-pressed={on}
                            onClick={() => onPick(on ? "" : d.iso)}
                            title={d.posts.join(", ") || undefined}
                            className={[
                                "flex min-h-[4.75rem] w-full flex-col items-start justify-between rounded-lg px-2.5 py-2 text-left leading-tight",
                                on ? "bg-ink text-white" : d.posts.length === 0 ? "bg-mint-field hover:outline-2 hover:outline-ink" : "bg-stone text-soft hover:outline-2 hover:outline-ink"
                            ].join(" ")}
                        >
                            <span>{d.weekday} <strong className="block">{d.day}</strong></span>
                            <span className="text-[14px]">{what}</span>
                            {d.posts.length > 0 && <span className="sr-only">: {d.posts.join(", ")}</span>}
                        </button>
                    </li>
                );
            })}
        </ol>
        <p className="hint mt-2">Un post della casa appena approvato può non comparire ancora.</p>
        </>
    );
}

function Preview({ type, picks, caption, hashtags }: { type: string; picks: Pick[]; caption: string; hashtags: string }) {
    const first = picks[0];
    const tags = [...new Set(hashtags.split(/[\s,]+/).map((t) => t.replace(/^#+/, "")).filter(Boolean))].map((t) => `#${t}`).join(" ");
    const text = [caption.trim(), tags].filter(Boolean).join("\n\n");
    return (
        <div className="w-full max-w-[21rem]">
            <div className="bg-neutral p-4">
                <div className="bg-white">
                    <p className="px-4 py-3 font-semibold">ggomed</p>
                    {first ? (
                        first.file.type.startsWith("image/")
                            // eslint-disable-next-line @next/next/no-img-element
                            ? <img src={first.url} alt="La prima immagine del tuo post" className="block max-h-[26rem] w-full object-contain" />
                            : <video src={first.url} muted controls playsInline preload="metadata" className="block max-h-[26rem] w-full bg-ink object-contain" />
                    ) : (
                        <p className="flex aspect-[4/5] items-center justify-center bg-stone px-8 text-center text-soft">Qui compare {type === "Reel" ? "il tuo video" : "la tua immagine"}.</p>
                    )}
                    {type === "Carousel" && picks.length > 1 && (
                        <p className="flex justify-center gap-1.5 pt-2.5" aria-hidden="true">{picks.map((p, i) => <span key={p.key} className={`size-1.5 rounded-full ${i === 0 ? "bg-ink" : "bg-line"}`} />)}</p>
                    )}
                    <p className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words px-4 py-3">{text || <span className="text-soft">Il testo del post.</span>}</p>
                </div>
            </div>
            <p className="mt-3 text-center font-semibold">Così si vedrà</p>
        </div>
    );
}

export default function PostsPage() {
    // Only the collaborator proposes (the route refuses anyone else): JJ reads the list.
    const { data: session, status } = useSession();
    const reader = Boolean(session?.user?.role) && session?.user?.role !== "social";
    const [subs, setSubs] = useState<Sub[] | null>(null);
    const [loadError, setLoadError] = useState("");
    const [view, setView] = useState<"new" | "mine">("new");
    const [correcting, setCorrecting] = useState<Sub | null>(null);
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
    const [asked, setAsked] = useState(false);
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
    useEffect(() => {
        const read = () => setView(window.location.hash === "#miei" ? "mine" : "new");
        read();
        window.addEventListener("hashchange", read);
        return () => window.removeEventListener("hashchange", read);
    }, []);
    // Leaving mid-upload loses the form: ask first.
    useEffect(() => {
        if (!busy) return;
        const ask = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener("beforeunload", ask);
        return () => window.removeEventListener("beforeunload", ask);
    }, [busy]);

    /** A new proposal filled with the old words. The files cannot be carried over. */
    const correct = useCallback((s: Sub) => {
        setCorrecting(s);
        // Files chosen for another post must not leave with this one.
        setPicks((now) => { for (const p of now) URL.revokeObjectURL(p.url); return []; });
        setTitle(s.title); setType(TYPES.some(([t]) => t === s.contentType) ? s.contentType : "Static");
        setChannels(s.channels.filter((c) => (CHANNELS as readonly string[]).includes(c)));
        setCaption(s.caption); setHashtags(s.hashtags);
        setDate(s.date && !slotIsPast(s.date) ? s.date : ""); setNote("Sostituisce la versione rimandata da JJ."); setNoPatient(false); setMessage(null); setAsked(false);
        setView("new");
        window.history.replaceState(null, "", `/posts?correggi=${encodeURIComponent(s.id)}`);
        window.scrollTo?.({ top: 0 });
    }, []);
    const answered = useRef(false);
    useEffect(() => {
        if (!subs || answered.current) return;
        answered.current = true;
        const id = new URLSearchParams(window.location.search).get("correggi");
        const s = id ? subs.find((x) => x.id === id) : null;
        if (s && sentBackByJJ(s)) Promise.resolve().then(() => correct(s));
    }, [subs, correct]);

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
    const missing = [
        filesProblem,
        title.trim().length < 3 ? "Manca il titolo." : null,
        !caption.trim() ? "Manca il testo." : caption.trim().length > CAPTION_MAX ? "Il testo è troppo lungo." : null,
        channels.length === 0 ? "Scegli dove esce." : null,
        !noPatient ? "Conferma che nessun paziente è riconoscibile." : null,
    ].filter((m): m is string => Boolean(m));

    async function send() {
        setMessage(null);
        if (missing.length > 0) { setAsked(true); return; }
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
            setCorrecting(null); setAsked(false);
            window.history.replaceState(null, "", "/posts");
            setMessage({ bad: false, text: "Mandato. Il server prepara i file, la casa fa il controllo e poi passa a JJ." });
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

    const waiting = useMemo(() => new Set(waitingForCorrection(subs ?? []).map((s) => s.id)), [subs]);
    const jjSaid = correcting ? [...readHistory(correcting.notes).events].reverse().find((e) => e.sentBack)?.text : "";

    const tabs = (
        <div className="flex gap-1 px-10 max-sm:px-5" role="group" aria-label="Che cosa vedere">
            {([["new", correcting ? "La correzione" : "Nuovo"], ["mine", `I tuoi post${subs ? ` (${subs.length})` : ""}`]] as const).map(([id, label]) => (
                <button key={id} type="button" aria-pressed={view === id}
                    onClick={() => { setView(id); window.history.replaceState(null, "", id === "mine" ? "#miei" : window.location.pathname + window.location.search); }}
                    className={`min-h-11 rounded-xl px-4 font-semibold ${view === id ? "bg-ink text-white" : "hover:bg-stone"}`}>{label}</button>
            ))}
        </div>
    );

    if (status === "loading") return <p className="p-10 text-soft">Apro…</p>;
    if (view === "mine" || reader) return (
        <div>
            <header className="px-10 pb-6 pt-9 max-sm:px-5 max-sm:pt-6"><h1 className="document-title text-[2.5rem] max-sm:text-[2rem]">{reader ? "Post proposti" : "I tuoi post"}</h1></header>
            {!reader && tabs}
            <div className="max-w-4xl px-10 py-7 max-sm:px-5">
                {message && <p className={`notice mb-5 ${message.bad ? "" : "notice-ok"}`} role={message.bad ? "alert" : "status"}>{message.text}</p>}
                {loadError ? <p className="notice" role="alert">{loadError}</p> : subs === null ? <p className="text-soft">Apro…</p> : subs.length === 0 ? <p>Ancora nessuno.{reader ? "" : " Il primo si porta da «Nuovo»."}</p>
                    : subs.map((s) => <Card key={s.id} s={s} waiting={!reader && waiting.has(s.id)} reader={reader} onWithdraw={(id) => void withdraw(id)} onCorrect={correct} busy={busy} />)}
            </div>
        </div>
    );

    return (
        <div className="grid min-h-[100dvh] grid-cols-[minmax(0,1fr)_28.25rem] max-xl:grid-cols-[minmax(0,1fr)_24rem] max-lg:block">
            <div className="min-w-0 pb-12">
                <header className="px-10 pb-6 pt-9 max-sm:px-5 max-sm:pt-6">
                    <h1 className="document-title text-[2.5rem] max-sm:text-[2rem]">{correcting ? "Correggi e riproponi" : "Proponi un post"}</h1>
                    <p className="mt-2 max-w-[42rem] text-soft">Il tuo lavoro finito. Da qui non si pubblica niente: prima il controllo della casa, poi decide JJ.</p>
                </header>
                {tabs}

                {correcting && (
                    <div className="field-sun mt-6 px-10 py-5 max-sm:px-5">
                        <p className="font-bold">{jjSaid ? `JJ dice: “${jjSaid}”` : "JJ ti ha rimandato questo post."}</p>
                        <p>Il testo è già qui. I file vanno scelti di nuovo{correcting.files.length > 0 ? ": quelli di prima li scarichi da «I tuoi post»" : ""}.</p>
                    </div>
                )}

                <fieldset disabled={busy} className="max-w-3xl space-y-7 px-10 pt-7 max-sm:px-5">
                    <legend className="sr-only">Il post</legend>
                    <div role="radiogroup" aria-label="Che cosa porti?">
                        <p className="label mb-2">Che cosa porti?</p>
                        <div className="flex flex-wrap gap-2.5">
                            {TYPES.map(([id, label]) => <label key={id} className="choice"><input type="radio" name="type" checked={type === id} onChange={() => setType(id)} /> {label}</label>)}
                        </div>
                    </div>

                    <div>
                        <div className="field-rose p-5 max-sm:p-4">
                            {picks.length > 0 && (
                                <ol className="mb-4 space-y-2">
                                    {picks.map((p, i) => (
                                        <li key={p.key} className="flex items-center gap-3 rounded-xl bg-white p-2">
                                            {p.file.type.startsWith("image/")
                                                // eslint-disable-next-line @next/next/no-img-element
                                                ? <img src={p.url} alt="" className="h-16 w-14 flex-none rounded-md bg-neutral object-cover" />
                                                : <video src={p.url} muted preload="metadata" className="h-16 w-14 flex-none rounded-md bg-ink object-cover" />}
                                            <span className="min-w-0 flex-1 truncate">{i + 1}. {p.file.name}{p.uploadId ? ", salito" : ""}</span>
                                            {picks.length > 1 && <>
                                                <button type="button" className="flex size-11 flex-none items-center justify-center rounded-lg hover:bg-stone disabled:opacity-35" aria-label={`Sposta prima ${p.file.name}`} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" size={20} /></button>
                                                <button type="button" className="flex size-11 flex-none items-center justify-center rounded-lg hover:bg-stone disabled:opacity-35" aria-label={`Sposta dopo ${p.file.name}`} disabled={i === picks.length - 1} onClick={() => move(i, 1)}><Icon name="down" size={20} /></button>
                                            </>}
                                            <button type="button" className="flex size-11 flex-none items-center justify-center rounded-lg hover:bg-stone" aria-label={`Togli ${p.file.name}`} onClick={() => drop(p.key)}><Icon name="close" size={20} /></button>
                                        </li>
                                    ))}
                                </ol>
                            )}
                            <label className="choice bg-white">
                                <Icon name="plus" /> {picks.length === 0 ? (type === "Reel" ? "Scegli il video" : type === "Carousel" ? "Scegli le immagini" : "Scegli l'immagine") : "Aggiungi"}
                                <input ref={input} type="file" accept={ACCEPT} multiple={type === "Carousel"} onChange={(e) => add(e.target.files)} />
                            </label>
                            <p className="mt-2.5">{type === "Reel" ? "MP4 o MOV." : "JPG, PNG o WebP."} {picks.length > 0 && filesProblem ? filesProblem : type === "Carousel" ? "Da 2 a 10 immagini, nell'ordine in cui escono." : ""}</p>
                        </div>
                    </div>

                    <label className="label">Titolo interno <span className="hint font-normal">(non esce)</span>
                        <input className="field mt-1.5 font-normal" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></label>
                    <label className="label">Testo, in inglese
                        <textarea className="field mt-1.5 font-normal" rows={7} value={caption} onChange={(e) => setCaption(e.target.value)} />
                        <span className={`mt-1 block font-normal tabular ${caption.trim().length > CAPTION_MAX ? "text-alarm" : "text-soft"}`}>{caption.trim().length} di {CAPTION_MAX} caratteri</span></label>
                    <label className="label">Hashtag
                        <input className="field mt-1.5 font-normal" value={hashtags} maxLength={400} onChange={(e) => setHashtags(e.target.value)} placeholder="#menshealth #urology" /></label>

                    <div role="group" aria-label="Dove">
                        <p className="label mb-2">Dove</p>
                        <div className="flex flex-wrap gap-2.5">
                            {CHANNELS.map((c) => <label key={c} className="choice"><input type="checkbox" checked={channels.includes(c)} onChange={(e) => setChannels(e.target.checked ? [...channels, c] : channels.filter((x) => x !== c))} /> {c}</label>)}
                        </div>
                        <p className="hint mt-2">TikTok non passa da qui: si pubblica dal tuo accesso, dopo il sì di JJ.</p>
                    </div>

                    <div>
                        <p className="label">Quando, secondo te <span className="hint font-normal">(decide JJ)</span></p>
                        <FreeDays value={date} onPick={setDate} mine={subs ?? []} />
                        <label className="mt-3 flex flex-wrap items-center gap-3">
                            <span>Un altro giorno</span>
                            <input type="date" className="field w-auto" value={date} onChange={(e) => setDate(e.target.value)} />
                        </label>
                    </div>

                    <label className="label">Nota per JJ e il team <span className="hint font-normal">(facoltativa)</span>
                        <input className="field mt-1.5 font-normal" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></label>

                    <label className="flex min-h-11 cursor-pointer items-start gap-3">
                        <input type="checkbox" className="mt-0.5 size-6 flex-none" checked={noPatient} onChange={(e) => setNoPatient(e.target.checked)} />
                        <span className="font-semibold">Nessun paziente compare o è riconoscibile, nelle immagini, nell&apos;audio o nel testo.</span>
                    </label>

                    <div>
                        <button type="button" className="act-primary min-h-14 px-8" aria-describedby="manca" onClick={() => void send()}>{correcting ? "Riproponi a JJ" : "Manda a JJ"}</button>
                        <div id="manca" className="mt-3">
                            {missing.length > 0 && (asked
                                ? <ul className="notice list-disc pl-8" role="alert">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
                                : <p className="hint">{missing.length === 1 ? missing[0] : `Mancano ${missing.length} cose prima di mandarlo.`}</p>)}
                        </div>
                    </div>
                </fieldset>
                <div className="max-w-3xl px-10 pt-4 max-sm:px-5">
                    {progress && <p className="notice notice-ok" role="status">{progress} Tieni aperta la pagina.</p>}
                    {message && <p className={`notice ${message.bad ? "" : "notice-ok"}`} role={message.bad ? "alert" : "status"}>{message.text}</p>}
                </div>
            </div>
            <aside className="field-rose px-8 py-12 max-lg:py-9" aria-label="Anteprima">
                <div className="sticky top-12 flex justify-center max-lg:static"><Preview type={type} picks={picks} caption={caption} hashtags={hashtags} /></div>
            </aside>
        </div>
    );
}
