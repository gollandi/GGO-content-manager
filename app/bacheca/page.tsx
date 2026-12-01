"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHead } from "../../components/Ui";
import type { BoardThreadView, BoardView, OutboxEntry } from "../../lib/board/types";

/**
 * La Bacheca — the house board, where the intercom used to be (HOUSE-0010).
 *
 * JJ reads every thread, open and closed, and writes as `jj`: a new thread,
 * a reply, or a closure. Writes are queued here and reach the house when the
 * Mac bridge runs them through `operations/house-board.js`; until then they
 * show as pending, and a refusal stays on screen. Nothing here publishes.
 */

type Lang = "it" | "en";
type Mode = "open" | "reply" | "close";

interface Draft {
    id: string;
    date: string;
}

const STALE_AFTER_MS = 2 * 3_600_000;

const newDraft = (): Draft => ({
    id: `jj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    date: new Date().toISOString(),
});

function slugify(title: string): string {
    return title
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 70)
        .replace(/-+$/g, "");
}

const formatDate = (iso: string | null) =>
    iso
        ? new Date(iso).toLocaleString("it-IT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
        : "—";

const recipientsOf = (to: string | string[] | undefined) => (Array.isArray(to) ? to : to ? [to] : []);

async function send(payload: Record<string, unknown>): Promise<void> {
    const res = await fetch("/api/board", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
    if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `Il Cockpit ha risposto ${res.status}`);
    }
}

/** Handles are data; only the shown name is made readable. */
const HANDLE_LABEL: Record<string, string> = { house: "La casa", jj: "JJ" };
const handleLabel = (name: string) => HANDLE_LABEL[name] ?? name.charAt(0).toUpperCase() + name.slice(1);

function RecipientPicker({
    roster,
    value,
    onChange,
    disabled,
}: {
    roster: readonly string[];
    value: string[];
    onChange: (next: string[]) => void;
    disabled: boolean;
}) {
    const options = ["house", ...roster.filter((name) => name !== "jj"), "jj"];
    return (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Destinatari">
            {options.map((name) => {
                const on = value.includes(name);
                return (
                    <button
                        key={name}
                        type="button"
                        disabled={disabled}
                        aria-pressed={on}
                        onClick={() => onChange(on ? value.filter((v) => v !== name) : [...value, name])}
                        className={on ? "act-primary" : "act-quiet"}
                    >
                        {handleLabel(name)}
                    </button>
                );
            })}
        </div>
    );
}

function LangPicker({ value, onChange, disabled }: { value: Lang; onChange: (l: Lang) => void; disabled: boolean }) {
    return (
        <div className="flex gap-2" role="radiogroup" aria-label="Lingua">
            {(["it", "en"] as const).map((lang) => (
                <button
                    key={lang}
                    type="button"
                    role="radio"
                    aria-checked={value === lang}
                    disabled={disabled}
                    onClick={() => onChange(lang)}
                    className={value === lang ? "act-primary" : "act-quiet"}
                >
                    {lang === "it" ? "Italiano" : "Inglese"}
                </button>
            ))}
        </div>
    );
}

function useSubmit(onDone: () => void) {
    const [draft, setDraft] = useState<Draft>(newDraft);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const submit = async (payload: Record<string, unknown>) => {
        setBusy(true);
        setError(null);
        try {
            // The same id and date on every retry, so a double tap is one message.
            await send({ ...payload, id: draft.id, date: draft.date });
            setDraft(newDraft());
            onDone();
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setBusy(false);
        }
    };
    return { busy, error, submit };
}

function Composer({ roster, existing, onDone }: { roster: readonly string[]; existing: Set<string>; onDone: () => void }) {
    const [title, setTitle] = useState("");
    const [to, setTo] = useState<string[]>(["house"]);
    const [lang, setLang] = useState<Lang>("it");
    const [tags, setTags] = useState("");
    const [body, setBody] = useState("");
    const { busy, error, submit } = useSubmit(() => {
        setTitle("");
        setTags("");
        setBody("");
        onDone();
    });
    const threadId = slugify(title);
    const clash = existing.has(threadId);
    const ready = threadId.length >= 3 && !clash && to.length > 0 && body.trim().length > 0;

    return (
        <div className="field-rose p-5 max-sm:p-4">
            <div className="max-w-2xl space-y-5">
                <div>
                    <label className="label" htmlFor="board-title">
                        Conversazione
                    </label>
                    <input id="board-title" value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} className="field mt-1.5" placeholder="Di che cosa si tratta" />
                    <p className="mt-1">
                        {threadId ? threadId : "l'id nasce dal titolo"}
                        {clash && ": c'è già in bacheca, rispondi lì"}
                    </p>
                </div>

                <div>
                    <p className="label mb-2">A chi</p>
                    <RecipientPicker roster={roster} value={to} onChange={setTo} disabled={busy} />
                </div>

                <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
                    <div>
                        <p className="label mb-2">Lingua</p>
                        <LangPicker value={lang} onChange={setLang} disabled={busy} />
                    </div>
                    <div>
                        <label className="label" htmlFor="board-tags">
                            Tag (facoltativi)
                        </label>
                        <input id="board-tags" value={tags} onChange={(e) => setTags(e.target.value)} disabled={busy} className="field mt-1.5" placeholder="separati da virgole" />
                    </div>
                </div>

                <div>
                    <label className="label" htmlFor="board-body">
                        Messaggio
                    </label>
                    <textarea id="board-body" value={body} onChange={(e) => setBody(e.target.value)} disabled={busy} rows={5} className="field mt-1.5" />
                </div>

                {error && <p className="notice" role="alert">{error}</p>}
                <button
                    type="button"
                    className="act-primary"
                    disabled={busy || !ready}
                    onClick={() =>
                        void submit({ mode: "open", threadId, to, lang, body, tags: tags.split(",").map((t) => t.trim()).filter(Boolean) })
                    }
                >
                    {busy ? "Appendo…" : "Appendi in bacheca"}
                </button>
            </div>
        </div>
    );
}

function ThreadActions({ thread, roster, onDone }: { thread: BoardThreadView; roster: readonly string[]; onDone: () => void }) {
    const defaultTo = thread.opener && thread.opener !== "jj" ? [thread.opener] : thread.recipients.filter((r) => r !== "jj");
    const [mode, setMode] = useState<"reply" | "close">("reply");
    const [to, setTo] = useState<string[]>(defaultTo.length ? defaultTo : ["house"]);
    const [lang, setLang] = useState<Lang>((thread.events.at(-1)?.lang as Lang) ?? "it");
    const [body, setBody] = useState("");
    const { busy, error, submit } = useSubmit(() => {
        setBody("");
        onDone();
    });
    const ready = body.trim().length > 0 && (mode === "close" || to.length > 0);

    const bodyId = `reply-${thread.threadId}`;
    return (
        <div className="mt-5 border-t border-line pt-4">
            <div className="mb-3 flex gap-2">
                {(["reply", "close"] as const).map((m) => (
                    <button
                        key={m}
                        type="button"
                        onClick={() => setMode(m)}
                        aria-pressed={mode === m}
                        className={mode === m ? "act-outline" : "act-text"}
                    >
                        {m === "reply" ? "Rispondi" : "Chiudi la conversazione"}
                    </button>
                ))}
            </div>
            {mode === "reply" && (
                <div className="mb-3">
                    <RecipientPicker roster={roster} value={to} onChange={setTo} disabled={busy} />
                </div>
            )}
            <div className="mb-3">
                <LangPicker value={lang} onChange={setLang} disabled={busy} />
            </div>
            <label htmlFor={bodyId} className="label mb-1.5">
                {mode === "reply" ? "Rispondi" : "Perché la chiudi"}
            </label>
            <textarea
                id={bodyId}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                disabled={busy}
                rows={3}
                placeholder={mode === "reply" ? "La tua risposta" : "Il motivo"}
                className="field"
            />
            {error && <p className="notice mt-2" role="alert">{error}</p>}
            <div className="mt-3 flex justify-end">
                <button
                    type="button"
                    className="act-primary"
                    disabled={busy || !ready}
                    onClick={() =>
                        void submit(
                            mode === "reply"
                                ? { mode, threadId: thread.threadId, to, lang, body }
                                : { mode, threadId: thread.threadId, lang, body }
                        )
                    }
                >
                    {busy ? "Invio…" : mode === "reply" ? "Rispondi come JJ" : "Chiudi come JJ"}
                </button>
            </div>
        </div>
    );
}

function Thread({ thread, roster, onDone }: { thread: BoardThreadView; roster: readonly string[]; onDone: () => void }) {
    const [open, setOpen] = useState(false);
    return (
        <li className="border-t border-line py-5">
            <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="block min-h-11 w-full text-left">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <p className="min-w-0 break-words text-[1.25rem] font-bold leading-tight">{thread.threadId}</p>
                    <span className={`shrink-0 font-semibold ${thread.closed ? "text-soft" : ""}`}>
                        {thread.closed ? `chiusa da ${handleLabel(thread.closedBy ?? "")}` : "aperta"}
                    </span>
                </div>
                <p className="mt-1 text-soft">
                    {handleLabel(thread.opener ?? "")} → {thread.recipients.map(handleLabel).join(", ")} · {thread.events.length} messaggi ·{" "}
                    <span>{formatDate(thread.lastDate)}</span>
                    {thread.pending && <span className="ml-2 font-semibold text-ink">in attesa del Mac</span>}
                </p>
                {thread.tags.length > 0 && <p className="mt-1 text-soft">#{thread.tags.join(" #")}</p>}
            </button>

            {open && (
                <>
                    <ol className="mt-4 space-y-3">
                        {thread.events.map((event) => (
                            <li
                                key={event.id}
                                className={`max-w-[62ch] px-5 py-3.5 ${event.from === "jj" ? "field-mint" : "field-stone"}`}
                            >
                                <p className="text-soft">
                                    <strong className="text-ink">{handleLabel(event.from)}</strong>
                                    {event.kind === "close" ? ", ha chiuso la conversazione" : ` → ${recipientsOf(event.to).map(handleLabel).join(", ")}`}
                                    {" · "}
                                    {formatDate(event.date)}
                                    {" · "}
                                    {event.lang === "it" ? "italiano" : event.lang === "en" ? "inglese" : event.lang}
                                    {event.pending && " · in attesa"}
                                </p>
                                <p className="mt-1 whitespace-pre-wrap leading-relaxed">{event.body}</p>
                            </li>
                        ))}
                    </ol>
                    {!thread.closed && <ThreadActions thread={thread} roster={roster} onDone={onDone} />}
                </>
            )}
        </li>
    );
}

function Refused({ entries }: { entries: OutboxEntry[] }) {
    if (entries.length === 0) return null;
    return (
        <section className="mb-9">
            <h2 className="mb-3 text-[1.25rem] font-bold">Rifiutati dalla casa ({entries.length})</h2>
            <ul className="space-y-3">
                {entries.map((entry) => (
                    <li key={entry.event.id} className="notice">
                        <p className="font-bold">
                            {entry.event.kind} · {entry.event.threadId} · {formatDate(entry.event.date)}
                        </p>
                        <p className="mt-1">{entry.reason}</p>
                        <p className="mt-1 whitespace-pre-wrap font-normal text-ink">{entry.event.body}</p>
                    </li>
                ))}
            </ul>
        </section>
    );
}

export default function BachecaPage() {
    const [board, setBoard] = useState<BoardView | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [composing, setComposing] = useState(false);
    const [agent, setAgent] = useState("");
    const [status, setStatus] = useState<"all" | "open" | "closed">("all");
    const [tag, setTag] = useState("");

    const load = useCallback(async () => {
        try {
            const res = await fetch("/api/board", { cache: "no-store" });
            const data = (await res.json()) as BoardView & { error?: string };
            if (!res.ok) throw new Error(data.error || `Il Cockpit ha risposto ${res.status}`);
            setBoard(data);
            setLoadError(null);
        } catch (err) {
            setLoadError(err instanceof Error ? err.message : String(err));
        }
    }, []);

    useEffect(() => {
        void load();
        const agentParam = new URLSearchParams(window.location.search).get("agent");
        if (agentParam) setAgent(agentParam);
    }, [load]);

    const allTags = useMemo(() => [...new Set((board?.threads ?? []).flatMap((t) => t.tags))].sort(), [board]);
    const existing = useMemo(() => new Set((board?.threads ?? []).map((t) => t.threadId)), [board]);
    const threads = useMemo(
        () =>
            (board?.threads ?? []).filter(
                (t) =>
                    (!agent || t.participants.includes(agent) || t.recipients.includes(agent)) &&
                    (status === "all" || (status === "open" ? !t.closed : t.closed)) &&
                    (!tag || t.tags.includes(tag))
            ),
        [board, agent, status, tag]
    );

    const stale = board && (!board.syncedAt || Date.now() - Date.parse(board.syncedAt) > STALE_AFTER_MS);

    return (
        <div className="pb-12">
            <PageHead
                title="La Bacheca"
                lead="La bacheca della casa: ogni conversazione, aperta o chiusa. Scrivi come JJ, in italiano o in inglese. I tuoi messaggi arrivano agli agenti quando il Mac li raccoglie; la bacheca vive in ernesto-agents-house."
            />
            <div className="max-w-3xl px-10 max-sm:px-5">
                <p className={`mb-6 ${stale ? "font-semibold text-alarm" : "text-soft"}`}>
                    {board
                        ? board.syncedAt
                            ? `Bacheca ricevuta dal Mac ${formatDate(board.syncedAt)}${stale ? ": il Mac non si sincronizza da più di due ore" : ""}`
                            : "Il Mac non ha ancora inviato la bacheca"
                        : "Carico…"}
                </p>

                {loadError && (
                    <p className="notice mb-6" role="alert">
                        Non riesco a leggere la bacheca: {loadError}
                    </p>
                )}

                {board && (
                    <>
                        <Refused entries={board.rejected} />

                        <section className="mb-9">
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                                <h2 className="text-[1.25rem] font-bold">Nuova conversazione</h2>
                                <button type="button" onClick={() => setComposing((v) => !v)} className={composing ? "act-text" : "act-outline"}>
                                    {composing ? "Chiudi" : "Scrivi"}
                                </button>
                            </div>
                            {composing && (
                                <Composer
                                    roster={board.roster}
                                    existing={existing}
                                    onDone={() => {
                                        setComposing(false);
                                        void load();
                                    }}
                                />
                            )}
                        </section>

                        <section>
                            <h2 className="mb-3 text-[1.25rem] font-bold">Conversazioni ({threads.length})</h2>
                            <div className="mb-4 grid grid-cols-3 gap-3 max-sm:grid-cols-1">
                                <div>
                                    <label htmlFor="board-agent" className="label">Agente</label>
                                    <select id="board-agent" value={agent} onChange={(e) => setAgent(e.target.value)} className="field mt-1.5">
                                        <option value="">Tutti gli agenti</option>
                                        {["house", ...board.roster].map((name) => (
                                            <option key={name} value={name}>
                                                {handleLabel(name)}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="board-status" className="label">Stato</label>
                                    <select id="board-status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="field mt-1.5">
                                        <option value="all">Aperte e chiuse</option>
                                        <option value="open">Aperte</option>
                                        <option value="closed">Chiuse</option>
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="board-tag" className="label">Tag</label>
                                    <select id="board-tag" value={tag} onChange={(e) => setTag(e.target.value)} className="field mt-1.5">
                                        <option value="">Tutti i tag</option>
                                        {allTags.map((t) => (
                                            <option key={t} value={t}>
                                                #{t}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                            {threads.length === 0 ? (
                                <p className="py-6 text-soft">
                                    {board.threads.length === 0 ? "La bacheca è vuota" : "Nessuna conversazione con questi filtri"}
                                </p>
                            ) : (
                                <ul>
                                    {threads.map((thread) => (
                                        <Thread key={thread.threadId} thread={thread} roster={board.roster} onDone={() => void load()} />
                                    ))}
                                </ul>
                            )}
                        </section>
                    </>
                )}
            </div>
        </div>
    );
}
