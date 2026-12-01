"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHead } from "../../components/Ui";
import type { BoardThreadView, BoardView } from "../../lib/board/types";
import { STRATEGY_OUTLINE, routeRecipients, type BriefKind } from "../../lib/social/briefs";

/**
 * Briefs — the social media manager speaks to the house: a brief to the
 * agents, or a social strategy Ernesto plans inside. Messages go on the house
 * board under her own name; the agents read them at their next slot (Ernesto
 * at 07:15, 13:00 and 18:00) and answer here. Ernesto owes her a hearing
 * second only to JJ's (JJ, 2026-12-01): the house enforces it. Nothing said here publishes
 * anything: every post still waits for JJ's approval.
 */

const WHO: Record<string, string> = {
    ernesto: "Ernesto, il piano social",
    samantha: "Samantha, testi e risposte",
    ginevra: "Ginevra, reel generativi",
    greta: "Greta, montaggio",
    titti: "Titti, girato grezzo",
    natascia: "Natascia, i numeri",
    edmondo: "Edmondo, il sito",
    berenice: "Berenice, ricerca e argomenti",
    daria: "Daria, pagine del sito",
    emily: "Emily, newsletter",
    ambrogio: "Ambrogio, se qualcosa non funziona (il lunedì)",
    jj: "JJ",
};

/** The thread's id is the house's; people read its words: the date goes, the dashes too. */
const threadTitle = (id: string): string => {
    const words = id.replace(/^\d{4}-\d{2}-\d{2}-/, "").replace(/[-_]+/g, " ").trim();
    return words ? words[0].toUpperCase() + words.slice(1) : id;
};
const NAMES: Record<string, string> = { jj: "JJ" };
const personName = (h: string): string => NAMES[h] ?? h[0].toUpperCase() + h.slice(1);

interface State { handle: string; recipients: string[]; board: BoardView }

function Thread({ t, handle, recipients, act, busy }: {
    t: BoardThreadView; handle: string; recipients: string[]; busy: boolean;
    act: (body: Record<string, unknown>) => Promise<boolean>;
}) {
    const [reply, setReply] = useState("");
    const others = useMemo(
        () => [...new Set([...t.participants, ...t.recipients])].filter((r) => r !== handle && recipients.includes(r)),
        [t, handle, recipients],
    );
    const strategy = t.tags.includes("strategy");
    return (
        <article className="border-t border-line py-7 first:border-t-0">
            <header className="flex flex-wrap items-baseline justify-between gap-x-4">
                <h3 className="text-[1.25rem] font-bold tracking-[-0.015em]">{strategy ? "Strategia: " : ""}{threadTitle(t.threadId)}</h3>
                <p className="text-soft">
                    {t.closed ? `chiusa da ${personName(t.closedBy ?? "")}` : "aperta"}{t.pending ? ", la casa la prende fra poco" : ""}
                </p>
            </header>
            {t.earlierHidden ? <p className="text-soft">Ti hanno aggiunto a questa conversazione dopo; i messaggi precedenti non sono mostrati.</p> : null}
            <ol className="mt-4 space-y-3">
                {t.events.map((e) => (
                    <li key={e.id} className={`max-w-[62ch] px-5 py-3.5 ${e.from === handle ? "field-stone" : "field-mint ml-8 max-sm:ml-4"}`}>
                        <p className="text-soft">
                            <strong className="text-ink">{e.from === handle ? "Tu" : personName(e.from)}</strong>, {new Date(e.date).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                            {e.tags?.includes("quick-reply") ? ", risposta rapida" : ""}
                            {e.kind === "close" ? ", ha chiuso la conversazione" : ""}{e.pending ? ", non ancora consegnato" : ""}
                        </p>
                        <p className="whitespace-pre-wrap break-words">{e.body}</p>
                    </li>
                ))}
            </ol>
            {!t.closed && (
                <div className="mt-4 max-w-[62ch] space-y-3">
                    <textarea aria-label={`Rispondi in ${threadTitle(t.threadId)}`} value={reply} onChange={(e) => setReply(e.target.value)} rows={2}
                        className="field" placeholder={others.length ? `Rispondi a ${others.map(personName).join(", ")}` : "Rispondi"} />
                    <div className="flex flex-wrap gap-2">
                        <button type="button" className="act-outline" disabled={busy || !reply.trim() || others.length === 0}
                            onClick={async () => { if (await act({ mode: "reply", threadId: t.threadId, to: others, body: reply })) setReply(""); }}>Rispondi</button>
                        {t.opener === handle && (
                            <button type="button" className="act-text" disabled={busy}
                                onClick={() => window.confirm("Chiudere questa conversazione? Gli agenti smettono di leggerla; una strategia chiusa smette di orientare il piano di Ernesto.") && act({ mode: "close", threadId: t.threadId })}>
                                Chiudi la conversazione…
                            </button>
                        )}
                    </div>
                </div>
            )}
        </article>
    );
}

export default function BriefsPage() {
    const [state, setState] = useState<State | null>(null);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [refused, setRefused] = useState(false);
    const [busy, setBusy] = useState(false);
    const [kind, setKind] = useState<BriefKind>("brief");
    const [title, setTitle] = useState("");
    const [to, setTo] = useState<string[]>(["ernesto"]);
    const [body, setBody] = useState("");

    const load = useCallback(async () => {
        const res = await fetch("/api/social/briefs", { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) { setError(json.error || `Caricamento non riuscito (${res.status})`); return; }
        setError("");
        setState(json);
    }, []);
    useEffect(() => { void load(); }, [load]);

    const act = useCallback(async (payload: Record<string, unknown>) => {
        setBusy(true); setNotice(""); setRefused(false);
        try {
            const res = await fetch("/api/social/briefs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) { setRefused(true); setNotice(json.error || "Non inviato."); return false; }
            setNotice("In coda. La casa lo prende alla prossima sincronizzazione (entro pochi minuti) e gli agenti al loro prossimo turno.");
            await load();
            return true;
        } finally { setBusy(false); }
    }, [load]);

    const switchKind = (k: BriefKind) => {
        setKind(k);
        if (k === "strategy") { setTo(["ernesto"]); if (!body.trim()) setBody(STRATEGY_OUTLINE); }
        else if (body === STRATEGY_OUTLINE) setBody("");
    };

    // Who will really read it: the runner of an agent with no slot is added on send.
    const routed = to.length > 0 && state ? routeRecipients(to, kind, state.recipients) : [];
    const threads = state?.board.threads ?? [];
    const open = threads.filter((t) => !t.closed);
    const closed = threads.filter((t) => t.closed);

    return (
        <div className="pb-12">
            <PageHead title="Brief" lead="Di' alla casa cosa produrre. Parte con il tuo nome; da qui non si pubblica niente." />

            {error ? <p className="notice mx-10 max-sm:mx-5" role="alert">{error}</p> : !state ? <p className="px-10 text-soft max-sm:px-5">Apro…</p> : (
                <>
                    <section className="field-rose px-10 py-9 max-sm:px-5 max-sm:py-7" aria-label="Nuovo">
                        <div className="max-w-3xl space-y-6">
                            <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label="Tipo">
                                <label className="choice"><input type="radio" name="kind" checked={kind === "brief"} onChange={() => switchKind("brief")} /> Un brief agli agenti</label>
                                <label className="choice"><input type="radio" name="kind" checked={kind === "strategy"} onChange={() => switchKind("strategy")} /> Una strategia social</label>
                            </div>
                            {kind === "strategy" && (
                                <p>Una strategia va a Ernesto, con copia a JJ, e orienta ogni suo piano finché non la chiudi o ne apri una nuova. Se JJ ha una strategia aperta, la sua viene prima.</p>
                            )}
                            <label className="label">Titolo
                                <input aria-label="Titolo" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Reel di dicembre sul varicocele" className="field mt-1.5 font-normal" /></label>
                            {kind === "brief" && (
                                <fieldset>
                                    <legend className="label mb-2">A chi</legend>
                                    <div className="flex flex-wrap gap-2">
                                        {state.recipients.map((r) => (
                                            <label key={r} className="choice">
                                                <input type="checkbox" checked={to.includes(r)}
                                                    onChange={(e) => setTo(e.target.checked ? [...to, r] : to.filter((x) => x !== r))} /> {WHO[r] ?? r}
                                            </label>
                                        ))}
                                    </div>
                                </fieldset>
                            )}
                            <label className="label">Che cosa vuoi
                                <textarea aria-label="Brief" value={body} onChange={(e) => setBody(e.target.value)} rows={kind === "strategy" ? 10 : 5}
                                    className="field mt-1.5 font-normal" placeholder="Cosa, per chi, entro quando e perché." /></label>
                            {routed.includes("ernesto") && <p className="text-soft">Ernesto ti ascolta subito dopo JJ. Di solito ti arriva una risposta rapida in pochi minuti; poi Ernesto riprende il brief al turno delle 07:15, 13:00 o 18:00 e lo tiene presente finché non chiudi la conversazione.</p>}
                            {routed.includes("ambrogio") && <p className="text-soft">Ambrogio legge la bacheca una volta a settimana, il lunedì: se è urgente, scrivi a JJ.</p>}
                            <button type="button" className="act-primary min-h-14 px-8" disabled={busy || !title.trim() || !body.trim()}
                                onClick={async () => { if (await act({ mode: "open", kind, title, to, body })) { setTitle(""); setBody(""); } }}>
                                {kind === "strategy" ? "Invia la strategia" : "Invia il brief"}
                            </button>
                            {notice && <p className={`notice ${refused ? "" : "notice-ok"}`} role={refused ? "alert" : "status"}>{notice}</p>}
                        </div>
                    </section>

                    <div className="max-w-4xl px-10 pt-8 max-sm:px-5">
                        {state.board.rejected.length > 0 && (
                            <div className="notice mb-6">
                                <p className="font-bold">Non accettati dalla casa</p>
                                {state.board.rejected.map((r) => <p key={r.event.id}>{threadTitle(r.event.threadId)}: {r.reason}</p>)}
                            </div>
                        )}
                        <h2 className="document-title text-[1.75rem]">{open.length === 0 ? "Nessuna conversazione aperta" : open.length === 1 ? "Una conversazione aperta" : `${open.length} conversazioni aperte`}</h2>
                        {open.map((t) => <Thread key={t.threadId} t={t} handle={state.handle} recipients={state.recipients} act={act} busy={busy} />)}
                        {closed.length > 0 && (
                            <details className="border-t border-line">
                                <summary className="flex min-h-12 cursor-pointer items-center font-semibold">Chiuse ({closed.length})</summary>
                                {closed.map((t) => <Thread key={t.threadId} t={t} handle={state.handle} recipients={state.recipients} act={act} busy={busy} />)}
                            </details>
                        )}
                        <p className="mt-6 text-soft">Ultima sincronizzazione con la casa: {state.board.syncedAt ? new Date(state.board.syncedAt).toLocaleString("it-IT") : "mai"}.</p>
                    </div>
                </>
            )}
        </div>
    );
}
