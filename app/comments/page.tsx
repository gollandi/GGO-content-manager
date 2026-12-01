"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon, PageHead, Sheet, useArmed } from "../../components/Ui";
import type { CommentRow } from "../../lib/social/comments-notion";

/**
 * Comments — YouTube comments waiting for a reply, each with Samantha's
 * draft. The social media manager suggests a reply (Samantha drafts again
 * from it, through the house's clinical and compliance check) or marks the
 * draft as checked. A reply goes public only when JJ approves it: approving
 * is posting. A comment with health details is marked to be handled by hand
 * and never reaches an agent again (contract clause 10.4). Instagram,
 * TikTok and Facebook comments are not read by the house at all yet.
 */

const STATE: Record<string, string> = {
    Pending: "Aspetta JJ",
    Approved: "Approvata, esce al prossimo giro",
    "In production": "In pubblicazione",
    Done: "Risposta data",
};

function PublishReply({ row, n, text, busy, onClose, onYes }: { row: CommentRow; n: number; text: string; busy: boolean; onClose: () => void; onYes: () => void }) {
    const armed = useArmed();
    return (
        <Sheet title="Esce al pubblico su YouTube" tone="publish" lead={<p>In risposta a {row.author}, sotto «{row.videoTitle}».</p>} onClose={onClose}>
            <p className="max-h-72 overflow-y-auto whitespace-pre-wrap">{text}</p>
            <div className="mt-6 grid gap-2">
                <button type="button" className="act-publish min-h-14" disabled={!armed || busy} onClick={onYes}>Sì, pubblica la bozza {n}</button>
                <button type="button" className="act-text" onClick={onClose}>Torna al commento</button>
            </div>
        </Sheet>
    );
}

function Card({ row, mayApprove, act, busy }: {
    row: CommentRow; mayApprove: boolean; busy: boolean;
    act: (payload: Record<string, unknown>) => Promise<boolean>;
}) {
    const [text, setText] = useState("");
    const [writing, setWriting] = useState(false);
    const [sheet, setSheet] = useState<"publish" | "manual" | null>(null);
    const pending = row.status === "Pending";
    const draft = row.latestDraft;
    return (
        <article className="border-t border-line first:border-t-0">
            <div className="grid grid-cols-2 max-lg:grid-cols-1">
                <div className="px-10 py-8 max-sm:px-5 max-sm:py-6">
                    <h3 className="text-[1.25rem] font-bold tracking-[-0.015em]">{row.author}</h3>
                    <p className="text-soft">
                        sotto {row.videoUrl ? <a className="underline" href={row.videoUrl} target="_blank" rel="noreferrer">{row.videoTitle}</a> : row.videoTitle}
                    </p>
                    <blockquote className="mt-4 max-w-[52ch] whitespace-pre-wrap text-[1.125rem]">{row.comment}</blockquote>
                </div>
                <div className={`px-10 py-8 max-sm:px-5 max-sm:py-6 ${pending ? "field-mint" : "field-stone"}`}>
                    <p className="font-bold">{draft ? `Bozza ${draft.n} di Samantha` : "Ancora nessuna bozza"}</p>
                    {draft ? <p className="mt-1 max-w-[52ch] whitespace-pre-wrap">{draft.text}</p>
                        : <p className="mt-1">{row.halted ? "L'ultima bozza non ha passato il controllo di conformità. Solo JJ può chiederne un'altra; un tuo suggerimento non basta." : row.noReply ? "Samantha consiglia di non rispondere." : "La casa prepara la bozza al prossimo giro."}</p>}
                    {row.staleApproval && <p className="mt-2 font-semibold">JJ ha approvato una bozza precedente; non è uscito niente. Aspetta di nuovo lui.</p>}
                    {!pending && <p className="mt-3 font-semibold">{STATE[row.status ?? ""] ?? row.status}{row.posted ? ", risposta pubblicata" : ""}</p>}
                    {row.suggestions.length > 0 && (
                        <div className="mt-4">
                            <p className="font-bold">Suggerimenti</p>
                            {row.suggestions.map((s) => <p key={s.k} className="whitespace-pre-wrap"><span className="text-soft">{s.by}:</span> {s.text}</p>)}
                        </div>
                    )}
                    {row.ready.length > 0 && <p className="mt-3 flex items-center gap-2"><Icon name="check" size={20} className="text-leaf" /> Controllata da {row.ready.map((r) => r.by).join("; ")}</p>}
                    {row.manual && <p className="notice mt-4">Da gestire a mano ({row.manual.by}): contiene dati sanitari, quindi nessun agente prepara bozze. JJ vede il segno.</p>}

                    {pending && !row.manual && (
                        <div className="mt-5 space-y-3">
                            {mayApprove && draft ? (
                                <button type="button" className="act-publish w-full" disabled={busy} onClick={() => setSheet("publish")}>Approva e pubblica…</button>
                            ) : draft ? (
                                <button type="button" className="act-primary w-full" disabled={busy}
                                    onClick={() => void act({ rowId: row.rowId, act: "ready", draftSeen: draft.n })}>Bozza {draft.n} pronta per JJ</button>
                            ) : null}
                            {writing ? (
                                <div>
                                    <label className="label">La risposta che suggerisci
                                        <textarea aria-label={`Suggerisci una risposta a ${row.author}`} autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={4} className="field mt-1.5 font-normal"
                                            placeholder="La risposta, o cosa dovrebbe dire. Samantha riscrive la bozza da qui." /></label>
                                    <p className="hint mt-1">Non copiare mai qui dati sanitari.</p>
                                    <div className="mt-2 flex flex-wrap gap-2">
                                        <button type="button" className="act-outline" disabled={busy || !text.trim() || row.halted}
                                            onClick={async () => { if (await act({ rowId: row.rowId, act: "suggest", text })) { setText(""); setWriting(false); } }}>Manda a Samantha</button>
                                        <button type="button" className="act-text" onClick={() => setWriting(false)}>Annulla</button>
                                    </div>
                                </div>
                            ) : (
                                <div className="flex flex-wrap gap-2">
                                    <button type="button" className="act-outline flex-1" disabled={busy || row.halted} onClick={() => setWriting(true)}>Suggerisci una risposta</button>
                                    {mayApprove && draft && (
                                        <button type="button" className="act-outline" disabled={busy}
                                            onClick={() => void act({ rowId: row.rowId, act: "ready", draftSeen: draft.n })}>Segna controllata</button>
                                    )}
                                </div>
                            )}
                            <button type="button" className="act-text -ml-2" disabled={busy} onClick={() => setSheet("manual")}>Contiene dati sanitari…</button>
                        </div>
                    )}
                </div>
            </div>
            {sheet === "publish" && draft && (
                <PublishReply row={row} n={draft.n} text={draft.text} busy={busy} onClose={() => setSheet(null)}
                    onYes={async () => { await act({ rowId: row.rowId, act: "approve", draftSeen: draft.n }); setSheet(null); }} />
            )}
            {sheet === "manual" && (
                <Sheet title="Il commento contiene dati sanitari?" lead={<p>Nessun agente preparerà più bozze: va gestito a mano, con una risposta approvata. JJ vede il segno.</p>} onClose={() => setSheet(null)}>
                    <div className="grid gap-2">
                        <button type="button" className="act-primary min-h-14" disabled={busy} onClick={async () => { await act({ rowId: row.rowId, act: "manual" }); setSheet(null); }}>Sì, da gestire a mano</button>
                        <button type="button" className="act-text" onClick={() => setSheet(null)}>Annulla</button>
                    </div>
                </Sheet>
            )}
        </article>
    );
}

export default function CommentsPage() {
    const [rows, setRows] = useState<CommentRow[] | null>(null);
    const [mayApprove, setMayApprove] = useState(false);
    const [unreadable, setUnreadable] = useState(0);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [refused, setRefused] = useState(false);
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        const res = await fetch("/api/social/comments", { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) { setError(json.error || `Caricamento non riuscito (${res.status})`); return; }
        setError(""); setRows(json.rows); setMayApprove(Boolean(json.mayApprove)); setUnreadable(json.unreadable ?? 0);
    }, []);
    useEffect(() => { void load(); }, [load]);

    const act = useCallback(async (payload: Record<string, unknown>) => {
        setBusy(true); setNotice(""); setRefused(false);
        try {
            const res = await fetch("/api/social/comments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) { setRefused(true); setNotice(json.error || "Non salvato."); return false; }
            setNotice(payload.act === "suggest" ? "Salvato. Samantha riscrive la bozza al prossimo giro." : payload.act === "approve" ? "Approvata: la risposta esce al prossimo giro." : "Segnato per JJ.");
            await load();
            return true;
        } finally { setBusy(false); }
    }, [load]);

    const waiting = useMemo(() => (rows ?? []).filter((r) => r.status === "Pending"), [rows]);
    const rest = useMemo(() => (rows ?? []).filter((r) => r.status !== "Pending"), [rows]);

    return (
        <div className="pb-12">
            <PageHead
                title={rows === null ? "Commenti" : waiting.length === 0 ? "Nessun commento aspetta una risposta" : waiting.length === 1 ? "Un commento aspetta una risposta" : `${waiting.length} commenti aspettano una risposta`}
                lead="Solo YouTube: la casa non legge ancora Instagram e Facebook. Una risposta esce solo con l'approvazione di JJ."
            />
            {notice && <p className={`notice mx-10 mb-5 max-sm:mx-5 ${refused ? "" : "notice-ok"}`} role={refused ? "alert" : "status"}>{notice}</p>}
            {error ? <p className="notice mx-10 max-sm:mx-5" role="alert">{error}</p> : rows === null ? <p className="px-10 text-soft max-sm:px-5">Apro…</p> : (
                <>
                    {unreadable > 0 && <p className="notice mx-10 mb-5 max-sm:mx-5" role="alert">{unreadable === 1 ? "Un commento non si è potuto leggere e non è mostrato." : `${unreadable} commenti non si sono potuti leggere e non sono mostrati.`}</p>}
                    {waiting.length > 0 && (
                        <section className="border-y border-line" aria-label="In attesa di risposta">
                            {waiting.map((r) => <Card key={r.rowId} row={r} mayApprove={mayApprove} act={act} busy={busy} />)}
                        </section>
                    )}
                    {rest.length > 0 && (
                        <details className="px-10 pt-6 max-sm:px-5">
                            <summary className="flex min-h-12 cursor-pointer items-center font-semibold">Approvati e con risposta, ultime due settimane ({rest.length})</summary>
                            <div className="-mx-10 max-sm:-mx-5">{rest.map((r) => <Card key={r.rowId} row={r} mayApprove={false} act={act} busy={busy} />)}</div>
                        </details>
                    )}
                </>
            )}
        </div>
    );
}
