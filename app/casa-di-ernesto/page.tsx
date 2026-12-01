"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import ErnestoOperationsBoard from "../../components/ErnestoOperationsBoard";
import { RunSummary } from "../../components/RunSummary";
import { RunConversation, isConversationRow } from "../../components/RunConversation";
import MarkdownBlock from "../../components/MarkdownBlock";
import MorningBrief from "../../components/MorningBrief";
import WeeklyCronReport from "../../components/WeeklyCronReport";
import { PageHead } from "../../components/Ui";
import type { Proposal, RunEvent } from "../../lib/runner/types";

/**
 * Module 3 — La Casa di Ernesto (conversational).
 * Brief → ricerca → PROPOSTA (testo + deliverables + sezioni interattive)
 * → chat con JJ → approvazione → bozze → critici → Studio.
 * I run restano in lista finché JJ non li archivia (post-publish).
 */

const SKILLS = [
    { id: "ggomed-page-writer-v2", label: "Pagine sito (page-writer)" },
    { id: "samantha-social-groupie", label: "Testi social (Samantha)" },
] as const;

interface RunMetaLite {
    runId: string;
    title: string;
    status: string;
    updatedAt: string;
    drafts: { draftId: string; docType: string; title: string }[];
    science: { claim: string; source: string; url: string }[];
    proposal: Proposal | null;
    proposalApproved: boolean;
    summary: string | null;
    usage?: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; estCostUsd: number };
    captions?: { rowId: string; rowTitle: string; platform: string | null; caption: string; hashtags: string }[];
}
interface LogRow { key: number; kind: "text" | "tool" | "status" | "jj"; text: string }
interface VerdictRow { critic: string; verdict: string }

// Colour never carries a state alone: each one is also a word.
const STATUS_LABEL: Record<string, { label: string; className: string }> = {
    "running": { label: "In corso", className: "font-semibold" },
    "awaiting-jj": { label: "Aspetta te", className: "field-sun px-2 py-0.5 font-semibold" },
    "done": { label: "Completo", className: "font-semibold text-leaf" },
    "error": { label: "Errore", className: "font-semibold text-alarm" },
    "archived": { label: "Archiviato", className: "text-soft" },
};

export default function CasaDiErnestoPage() {
    const [runs, setRuns] = useState<RunMetaLite[]>([]);
    const [activeId, setActiveId] = useState<string | null>(null);
    const [meta, setMeta] = useState<RunMetaLite | null>(null);
    const [log, setLog] = useState<LogRow[]>([]);
    const [verdicts, setVerdicts] = useState<VerdictRow[]>([]);
    const [input, setInput] = useState("");
    const [model, setModel] = useState("claude-opus-4-8");
    const [skill, setSkill] = useState<string>(SKILLS[0].id);
    const [streaming, setStreaming] = useState(false);
    // "Altri modi di avviare" is closed by default; a prefilled brief opens it.
    const [othersOpen, setOthersOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const keyRef = useRef(0);
    const logEndRef = useRef<HTMLDivElement>(null);

    const pushLog = useCallback((kind: LogRow["kind"], text: string) => {
        setLog((l) => {
            if (kind === "text" && l.length > 0 && l[l.length - 1].kind === "text") {
                const copy = l.slice();
                copy[copy.length - 1] = { ...copy[copy.length - 1], text: copy[copy.length - 1].text + text };
                return copy;
            }
            return [...l, { key: keyRef.current++, kind, text }];
        });
    }, []);

    const processEvent = useCallback((ev: RunEvent) => {
        switch (ev.type) {
            case "run.start": pushLog("status", "— nuovo giro —"); break;
            case "text": pushLog("text", ev.text); break;
            case "jj.said": pushLog("jj", ev.text); break;
            case "tool.use": pushLog("tool", `→ ${ev.name} ${ev.summary}`); break;
            case "tool.result": if (!ev.ok) pushLog("tool", `✗ ${ev.name}: ${ev.summary}`); break;
            case "science.recorded": pushLog("status", `Fonte registrata: ${ev.source}`); break;
            case "critics.verdict":
                setVerdicts((v) => [...v.filter((x) => x.critic !== ev.critic), { critic: ev.critic, verdict: ev.verdict }]);
                pushLog("status", `Verdetto di ${ev.critic === "tatiana" ? "Tatiana" : "Aspasia"} ricevuto`);
                break;
            case "proposal.presented": pushLog("status", "Proposta presentata: leggi il pannello e rispondi"); break;
            case "jj.asked": pushLog("status", `❓ ${ev.question}`); break;
            case "draft.created": pushLog("status", `Bozza creata: ${ev.title}`); break;
            case "run.paused": break;
            case "usage":
                setMeta((m) => (m ? { ...m, usage: ev.totals } : m));
                break;
            case "caption.written":
                setMeta((m) => (m ? { ...m, captions: [...(m.captions ?? []), ev.item] } : m));
                pushLog("status", `Caption scritta: ${ev.item.rowTitle}`);
                break;
            case "run.done": pushLog("status", ev.summary); break;
            case "run.error": setError(ev.message); break;
        }
    }, [pushLog]);

    const loadRuns = useCallback(async () => {
        try {
            const res = await fetch("/api/ernesto/runs");
            if (res.ok) setRuns((await res.json()).runs);
        } catch { /* offline — la lista resta */ }
    }, []);

    const openRun = useCallback(async (id: string) => {
        setActiveId(id);
        setLog([]);
        setVerdicts([]);
        setError(null);
        const res = await fetch(`/api/ernesto/runs/${id}`);
        if (!res.ok) { setError("Run non trovato"); return; }
        const { meta: m, events } = await res.json();
        setMeta(m);
        for (const ev of events as RunEvent[]) processEvent(ev);
    }, [processEvent]);

    useEffect(() => { void loadRuns(); }, [loadRuns]);

    // Prefill dal Topic Pool (?brief=…) o apertura run (?run=…) — window.location per evitare la
    // trappola Suspense di useSearchParams in prerender.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const runParam = params.get("run");
        const briefParam = params.get("brief");
        if (runParam) {
            void openRun(runParam);
            window.history.replaceState({}, "", "/casa-di-ernesto");
            return;
        }
        if (briefParam) {
            setInput(briefParam);
            setOthersOpen(true);
            window.history.replaceState({}, "", "/casa-di-ernesto");
        }
    }, [openRun]);
    const latestConversationEntry = [...log].reverse().find(isConversationRow);
    useEffect(() => { logEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [latestConversationEntry?.key, latestConversationEntry?.text]);

    async function consumeStream(res: Response) {
        if (!res.ok || !res.body) {
            const detail = await res.text().catch(() => "");
            throw new Error(`(${res.status}) ${detail.slice(0, 200)}`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let newRunId: string | null = null;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";
            for (const line of lines) {
                if (!line.trim()) continue;
                const ev = JSON.parse(line) as RunEvent;
                if (ev.type === "run.start") newRunId = ev.runId;
                processEvent(ev);
            }
        }
        return newRunId;
    }

    async function startRun() {
        setStreaming(true);
        setError(null);
        setLog([]);
        setVerdicts([]);
        setMeta(null);
        setActiveId(null);
        const controller = new AbortController();
        abortRef.current = controller;
        try {
            const res = await fetch("/api/ernesto/run", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ skill, brief: input, model }),
                signal: controller.signal,
            });
            const id = await consumeStream(res);
            setInput("");
            if (id) { await openRun(id); }
        } catch (err) {
            if (!(err instanceof DOMException && err.name === "AbortError")) {
                setError(err instanceof Error ? err.message : String(err));
            }
        } finally {
            setStreaming(false);
            abortRef.current = null;
            void loadRuns();
        }
    }

    async function reply(approve = false) {
        if (!activeId) return;
        setStreaming(true);
        setError(null);
        const controller = new AbortController();
        abortRef.current = controller;
        const message = input;
        try {
            const res = await fetch(`/api/ernesto/runs/${activeId}/reply`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ message: message || undefined, approve }),
                signal: controller.signal,
            });
            setInput("");
            await consumeStream(res);
            const mres = await fetch(`/api/ernesto/runs/${activeId}`);
            if (mres.ok) setMeta((await mres.json()).meta);
        } catch (err) {
            if (!(err instanceof DOMException && err.name === "AbortError")) {
                setError(err instanceof Error ? err.message : String(err));
            }
        } finally {
            setStreaming(false);
            abortRef.current = null;
            void loadRuns();
        }
    }

    async function archive(id: string) {
        await fetch(`/api/ernesto/runs/${id}/archive`, { method: "POST" });
        if (activeId === id) { setActiveId(null); setMeta(null); setLog([]); setVerdicts([]); }
        void loadRuns();
    }

    const canChat = !!activeId && !streaming && meta?.status !== "archived";
    const showApprove = !!meta?.proposal && !meta?.proposalApproved && meta?.status === "awaiting-jj" && !streaming;

    // The writing box is used twice: inside "Altri modi di avviare" to start a
    // new run, and in the conversation to answer the run that is open.
    const composer = (
        <div className="space-y-4">
            <div>
                <label htmlFor="run-input" className="label">{activeId ? "Rispondi" : "Brief del run"}</label>
                <textarea
                    id="run-input"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    disabled={streaming}
                    rows={3}
                    placeholder={activeId
                        ? "Rispondi, chiedi modifiche, dai indicazioni…"
                        : "Es. \"Pagina dedicata ai LUTS da collo vescicale + BNI, pubblico UK, con quiz di autovalutazione e diagramma anatomico.\""}
                    className="field mt-1.5"
                />
            </div>
            {!activeId && (
                <div className="grid max-w-2xl grid-cols-2 gap-3 max-sm:grid-cols-1">
                    <div>
                        <label htmlFor="run-skill" className="label">Cosa produce</label>
                        <select
                            id="run-skill"
                            value={skill}
                            onChange={(e) => setSkill(e.target.value)}
                            disabled={streaming}
                            className="field mt-1.5"
                            title="Cosa produce il run"
                        >
                            {SKILLS.map((s) => (
                                <option key={s.id} value={s.id}>{s.label}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="run-model" className="label">Modello</label>
                        <select
                            id="run-model"
                            value={model}
                            onChange={(e) => setModel(e.target.value)}
                            disabled={streaming}
                            className="field mt-1.5"
                            title="Modello del run: Sonnet 5 costa circa il 60% in meno"
                        >
                            <option value="claude-opus-4-8">Opus 4.8: qualità massima</option>
                            <option value="claude-sonnet-5">Sonnet 5: più economico</option>
                        </select>
                    </div>
                </div>
            )}
            <div className="flex flex-wrap gap-2">
                <button
                    onClick={() => (activeId ? void reply(false) : void startRun())}
                    disabled={streaming || !input.trim()}
                    className={activeId ? "act-primary" : "act-outline"}>
                    {streaming ? "…" : activeId ? "Invia" : "Avvia il run"}
                </button>
                {streaming && (
                    <button onClick={() => abortRef.current?.abort()} className="act-outline">
                        Ferma
                    </button>
                )}
            </div>
        </div>
    );

    const newRunReset = () => { setActiveId(null); setMeta(null); setLog([]); setVerdicts([]); setError(null); setOthersOpen(true); };

    return (
        <div className="pb-12">
            <PageHead
                title="Gli agenti"
                lead="Qui distribuisci il lavoro agli agenti. Il percorso: brief, ricerca, proposta, la tua approvazione, bozze, critici, Il Cancello."
            />
            <div className="grid grid-cols-[280px_1fr] gap-8 px-10 max-lg:grid-cols-1 max-sm:px-5">
                {/* ── Run history (persistent until archived) ── */}
                <aside className="max-lg:order-2">
                    <h2 className="mb-2 text-[1.25rem] font-bold">Run recenti</h2>
                    <ul>
                        {runs.map((r) => {
                            const s = STATUS_LABEL[r.status] ?? STATUS_LABEL["running"];
                            return (
                                <li key={r.runId}
                                    className={`cursor-pointer border-t border-line py-3 ${activeId === r.runId ? "field-stone px-3" : ""}`}
                                    onClick={() => void openRun(r.runId)}>
                                    <div className="line-clamp-2 font-medium">{r.title}</div>
                                    <div className="mt-1.5 flex items-center justify-between gap-2">
                                        <span className={s.className}>{s.label}</span>
                                        {r.status !== "archived" && (
                                            <button onClick={(e) => { e.stopPropagation(); void archive(r.runId); }}
                                                className="act-text">archivia</button>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                        {runs.length === 0 && <li className="border-t border-line py-3 text-soft">Nessun run ancora.</li>}
                    </ul>
                </aside>

                {/* ── Directive first, then the active run ── */}
                <main className="min-w-0">
                    <MorningBrief />

                    <ErnestoOperationsBoard
                        othersOpen={othersOpen}
                        onOthersToggle={setOthersOpen}
                        others={activeId ? (
                            <div>
                                <h3 className="text-[1.25rem] font-bold">Un nuovo run</h3>
                                <p className="mt-1 text-soft">Chiude il run aperto e ti lascia scrivere un brief nuovo.</p>
                                <button type="button" onClick={newRunReset} className="act-outline mt-3">Nuovo run</button>
                            </div>
                        ) : (
                            <div>
                                <h3 className="text-[1.25rem] font-bold">Avvia un run</h3>
                                <p className="mb-3 mt-1 text-soft">Scrivi un brief: l&apos;agente fa la ricerca e torna con una proposta.</p>
                                {composer}
                            </div>
                        )}
                    />

                    {error && <div className="notice mb-4" role="alert">
                        <p>Il passaggio richiesto non è stato completato. Prima di proseguire, occorre verificare il problema segnalato.</p>
                        <details className="mt-2"><summary className="flex min-h-11 cursor-pointer items-center">Dettaglio del problema</summary><p className="mt-2 whitespace-pre-wrap break-words">{error}</p></details>
                    </div>}

                    {/* Usage / cost strip */}
                    {meta?.usage && (
                        <div className="mb-6 grid grid-cols-5 gap-3 max-lg:grid-cols-2">
                            {[
                                { label: "Da cache (0.1×)", value: meta.usage.cacheReadTokens.toLocaleString() },
                                { label: "Scritti in cache", value: meta.usage.cacheWriteTokens.toLocaleString() },
                                { label: "Input pieno", value: meta.usage.inputTokens.toLocaleString() },
                                { label: "Output", value: meta.usage.outputTokens.toLocaleString() },
                                { label: "Costo stimato", value: `$${meta.usage.estCostUsd.toFixed(2)}` },
                            ].map((s) => (
                                <div key={s.label} className="field-stone px-3 py-2">
                                    <div className="font-bold">{s.value}</div>
                                    <div className="text-soft">{s.label}</div>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Proposal panel */}
                    {meta?.proposal && (
                        <section className="mb-6 border-t border-line pt-6">
                            <div className={`mb-4 flex flex-wrap items-center justify-between gap-3 ${showApprove ? "field-sun px-4 py-3" : ""}`}>
                                <h2 className="text-[1.25rem] font-bold">{meta.proposalApproved ? "Proposta (approvata)" : "Proposta: aspetta il tuo verdetto"}</h2>
                                {showApprove && (
                                    <button onClick={() => void reply(true)}
                                        className="act-primary">
                                        Approva e scrivi le bozze
                                    </button>
                                )}
                            </div>
                            <div className="mb-4 max-h-96 overflow-y-auto">
                                <MarkdownBlock content={meta.proposal.proposalMarkdown} />
                            </div>
                            {meta.proposal.deliverables.length > 0 && (
                                <div className="mb-4">
                                    <h3 className="mb-2 font-bold">Deliverable visivi</h3>
                                    <ul className="divide-y divide-line border-t border-line">
                                        {meta.proposal.deliverables.map((d, i) => (
                                            <li key={i} className="py-3">
                                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                                    <span className={`font-semibold ${d.inPage ? "text-leaf" : "text-soft"}`}>{d.inPage ? "la faccio io (svg in pagina)" : d.kind}</span>
                                                    <span className="font-medium">{d.title}</span>
                                                </div>
                                                <p className="mt-1 text-soft">{d.description}</p>
                                                {d.generationPrompt && (
                                                    <button
                                                        onClick={() => void navigator.clipboard.writeText(d.generationPrompt!)}
                                                        className="act-text mt-1">
                                                        Copia il prompt per Higgsfield o Canva
                                                    </button>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                            {meta.proposal.interactiveSections.length > 0 && (
                                <div>
                                    <h3 className="mb-2 font-bold">Sezioni interattive</h3>
                                    <ul className="flex flex-wrap gap-2">
                                        {meta.proposal.interactiveSections.map((s, i) => (
                                            <li key={i} className="field-mint px-3 py-2">
                                                <span className="font-bold">{s.block}</span> · {s.title}
                                                <span className="text-soft">: {s.note}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </section>
                    )}

                    {/* Drafts */}
                    {meta && meta.drafts.length > 0 && (
                        <section className="mb-6 border-t border-line pt-6">
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                                <h2 className="text-[1.25rem] font-bold">Bozze in Sanity: le decidi a Il Cancello</h2>
                                <Link
                                    href={`/review?run=${encodeURIComponent(meta.runId)}`}
                                    className="act-text shrink-0"
                                >
                                    Apri la revisione interna
                                </Link>
                            </div>
                            <ul className="divide-y divide-line border-t border-line">
                                {meta.drafts.map((d) => (
                                    <li key={d.draftId} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                                        <div>
                                            <div className="font-medium">{d.title}</div>
                                            <div className="text-soft">{d.docType}</div>
                                        </div>
                                        <Link
                                            href={`/review?run=${encodeURIComponent(meta.runId)}`}
                                            className="act-text shrink-0"
                                        >
                                            Decidi a Il Cancello
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}

                    {/* Captions (Family B) */}
                    {meta && (meta.captions?.length ?? 0) > 0 && (
                        <section className="mb-6 border-t border-line pt-6">
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                                <h2 className="text-[1.25rem] font-bold">Didascalie scritte sul Calendar: le decidi a Il Cancello</h2>
                                <Link
                                    href={`/review?run=${encodeURIComponent(meta.runId)}`}
                                    className="act-text shrink-0"
                                >
                                    Apri la revisione interna
                                </Link>
                            </div>
                            <ul className="divide-y divide-line border-t border-line">
                                {meta.captions!.map((c) => (
                                    <li key={c.rowId} className="py-2.5">
                                        <div className="font-medium">{c.rowTitle}{c.platform ? ` · ${c.platform}` : ""}</div>
                                        <p className="mt-1 whitespace-pre-wrap text-soft">{c.caption}</p>
                                        <p className="mt-0.5 text-soft">{c.hashtags}</p>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}

                    {/* Critics */}
                    {verdicts.length > 0 && (
                        <div className="mb-6 grid grid-cols-2 gap-6 max-lg:grid-cols-1">
                            {verdicts.map((v, i) => (
                                <section key={i} className="border-t border-line pt-6">
                                    <h2 className="mb-2 text-[1.25rem] font-bold">{v.critic === "tatiana" ? "Tatiana (avversariale)" : "Aspasia (personas)"}</h2>
                                    <div className="max-h-56 overflow-y-auto">
                                        <MarkdownBlock content={v.verdict} />
                                    </div>
                                </section>
                            ))}
                        </div>
                    )}

                    {/* Science ledger */}
                    {meta && meta.science.length > 0 && (
                        <details className="mb-6 border-t border-line">
                            <summary className="flex min-h-12 cursor-pointer items-center text-[1.25rem] font-bold">Registro fonti (Berenice): {meta.science.length}</summary>
                            <ul className="mt-2 divide-y divide-line">
                                {meta.science.map((s, i) => (
                                    <li key={i} className="py-2">
                                        <div>{s.claim}</div>
                                        <a href={s.url} target="_blank" rel="noreferrer" className="underline">{s.source} ↗</a>
                                    </li>
                                ))}
                            </ul>
                        </details>
                    )}

                    {/* Log / chat transcript: a new run is written under "Altri modi di avviare" */}
                    {activeId && (
                        <section className="mb-6 border-t border-line pt-6">
                            <h2 className="mb-3 text-[1.25rem] font-bold">Conversazione</h2>
                            {log.length > 0 && <RunConversation rows={log} endRef={logEndRef} />}
                            {composer}
                        </section>
                    )}
                    {!activeId && log.length > 0 && (
                        <section className="mb-6 border-t border-line pt-6">
                            <h2 className="mb-3 text-[1.25rem] font-bold">Run in corso</h2>
                            <RunConversation rows={log} endRef={logEndRef} />
                            {streaming && <button onClick={() => abortRef.current?.abort()} className="act-outline">Ferma</button>}
                        </section>
                    )}

                    {meta?.summary && activeId && meta.runId === activeId && <RunSummary key={`${activeId}:${meta.updatedAt}`} runId={activeId} version={meta.updatedAt} original={meta.summary} />}
                </main>
            </div>
        </div>
    );
}
