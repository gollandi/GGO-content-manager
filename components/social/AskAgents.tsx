"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { BoardThreadView } from "../../lib/board/types";
import { routeRecipients, RUN_BY } from "../../lib/social/briefs";
import { askAboutPost, personName, refusedAbout, spokenPart, threadsAbout, WHO, type PostRef } from "../../lib/social/agents";
import { eventWhen } from "../../lib/cancello/history";
import { Sheet } from "../Ui";

/**
 * Ask the house about one post, from the post. The message goes on the house
 * board through the Brief route, under the person's own name; the answer comes
 * at the agent's next slot and is read here and in Brief. It directs, it never
 * moves a status and never publishes.
 */

/** Who a post is usually about; the others are one tap away. */
const SOCIAL = ["ernesto", "samantha", "ginevra", "greta", "titti", "natascia"];

interface State { handle: string; recipients: string[]; board: { threads: BoardThreadView[]; rejected?: { event: { body: string }; reason: string | null }[] } }

export default function AskAgents({ post }: { post: PostRef }) {
    const [state, setState] = useState<State | null>(null);
    const [problem, setProblem] = useState("");
    const [open, setOpen] = useState(false);
    const [to, setTo] = useState<string[]>(["ernesto"]);
    const [text, setText] = useState("");
    const [busy, setBusy] = useState(false);
    const [refusal, setRefusal] = useState("");
    const [sent, setSent] = useState<"ernesto" | "others" | null>(null);

    const load = useCallback(async () => {
        try {
            const res = await fetch("/api/social/briefs", { cache: "no-store" });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !Array.isArray(json.recipients) || !Array.isArray(json.board?.threads)) {
                setProblem(json.error || "Adesso non riesco a raggiungere gli agenti.");
                return;
            }
            setProblem("");
            setState(json as State);
        } catch { setProblem("Adesso non riesco a raggiungere gli agenti."); }
    }, []);
    // Answers arrive by themselves: read again every minute while someone is
    // looking, and when they come back. The route reads the server's own copy.
    useEffect(() => {
        void load();
        const again = () => { if (!document.hidden) void load(); };
        const timer = setInterval(again, 60_000);
        document.addEventListener("visibilitychange", again);
        return () => { clearInterval(timer); document.removeEventListener("visibilitychange", again); };
    }, [load]);

    async function send() {
        if (busy) return;
        setBusy(true); setRefusal("");
        try {
            const res = await fetch("/api/social/briefs", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ mode: "open", kind: "brief", to, ...askAboutPost(post, text) }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) { setRefusal(json.error || "Non inviato. Riprova."); return; }
            setText(""); setOpen(false); setSent(routeRecipients(to, "brief", state?.recipients ?? []).includes("ernesto") ? "ernesto" : "others");
            await load();
        } catch { setRefusal("La connessione è caduta: non so se è partito. Guarda in Brief prima di riprovare."); } finally { setBusy(false); }
    }

    const about = state ? threadsAbout(state.board.threads, post.ref) : [];
    const refused = state ? refusedAbout(state.board.rejected ?? [], post.ref) : [];
    const agents = (state?.recipients ?? []).filter((r) => r !== "jj");
    const runners = [...new Set(to.flatMap((r) => (Object.hasOwn(RUN_BY, r) && !to.includes(RUN_BY[r]) ? [RUN_BY[r]] : [])))];

    const choice = (r: string) => (
        <label key={r} className="choice">
            <input type="checkbox" checked={to.includes(r)} onChange={(e) => setTo(e.target.checked ? [...to, r] : to.filter((x) => x !== r))} /> {WHO[r] ?? r}
        </label>
    );

    return (
        <section aria-label="Gli agenti su questo post">
            {about.length > 0 && (
                <div className="mb-4">
                    <h3 className="mb-2 text-[1.25rem] font-bold tracking-[-0.015em]">Con gli agenti</h3>
                    <ul className="space-y-3">
                        {about.slice(0, 3).map((t) => {
                            const asked = t.events.find((e) => e.from === state?.handle);
                            const answer = [...t.events].reverse().find((e) => e.from !== state?.handle && e.body.trim());
                            return (
                                <li key={t.threadId} className="bg-stone px-4 py-3">
                                    {asked && <p className="whitespace-pre-wrap break-words"><strong>Tu:</strong> {spokenPart(asked.body, post.ref)}</p>}
                                    {answer ? (
                                        <p className="mt-2 whitespace-pre-wrap break-words"><strong>{personName(answer.from)}{answer.tags?.includes("quick-reply") ? ", risposta rapida" : ""}:</strong> {answer.body}<span className="block text-soft">{eventWhen(answer.date)}</span></p>
                                    ) : (
                                        <p className="mt-1 text-soft">{t.closed ? "Chiusa senza risposta" : t.pending ? "La casa lo prende fra poco" : "Ancora nessuna risposta"}</p>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                    <Link href="/briefs" className="act-text -ml-2">Rispondi o chiudi in Brief</Link>
                </div>
            )}
            {refused.map((reason, i) => <p key={i} className="notice mb-3" role="alert">La casa non ha accettato una tua domanda: {reason}</p>)}
            {sent && <p className="notice notice-ok mb-3" role="status">Mandato. {sent === "ernesto" ? "Di solito Ernesto risponde in pochi minuti; il lavoro vero si fa al suo turno." : "La risposta arriva al turno dell'agente."} La leggi qui e in Brief.</p>}
            {problem && !state ? <p className="text-soft" role="status">{problem}</p> : (
                <button type="button" className="act-quiet" disabled={!state} aria-haspopup="dialog" onClick={() => { setRefusal(""); setOpen(true); }}>Chiedi agli agenti</button>
            )}
            {open && state && (
                <Sheet title="Chiedi agli agenti" lead={<p className="text-soft">{post.title}</p>} onClose={() => { if (!busy) setOpen(false); }}>
                    {refusal && <p className="notice mb-4" role="alert">{refusal}</p>}
                    <label className="label">Che cosa vuoi sapere, o che cosa va fatto
                        <textarea className="field mt-1.5 font-normal" rows={5} maxLength={3000} value={text} onChange={(e) => setText(e.target.value)} /></label>
                    <p className="hint mt-1.5">Il post è già indicato. Mai dati di pazienti. Da qui non si pubblica e non si sposta niente.</p>
                    <fieldset className="mt-5">
                        <legend className="label mb-2">A chi</legend>
                        <div className="flex flex-wrap gap-2">{agents.filter((r) => SOCIAL.includes(r)).map(choice)}</div>
                        {agents.some((r) => !SOCIAL.includes(r)) && (
                            <details className="mt-1">
                                <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Altri agenti</summary>
                                <div className="flex flex-wrap gap-2">{agents.filter((r) => !SOCIAL.includes(r)).map(choice)}</div>
                            </details>
                        )}
                    </fieldset>
                    {runners.length > 0 && <p className="hint mt-2">Passa anche da {runners.map(personName).join(" e ")}.</p>}
                    <div className="mt-5 grid gap-2">
                        <button type="button" className="act-primary min-h-14" disabled={busy || !text.trim() || to.length === 0} onClick={() => void send()}>{busy ? "Un momento…" : "Manda"}</button>
                        <button type="button" className="act-text" disabled={busy} onClick={() => setOpen(false)}>Annulla</button>
                    </div>
                </Sheet>
            )}
        </section>
    );
}
