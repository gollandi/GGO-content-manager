"use client";

import { useEffect, useState } from "react";
import { PageHead } from "../../components/Ui";
import MarkdownBlock from "../../components/MarkdownBlock";

/**
 * La Soffitta — the cockpit's self-improvement loop.
 * PROPOSALS, NEVER SELF-EDITS: the synthesis reads the system's journals
 * (critics' verdicts, JJ's corrections, impact outcomes, errors, costs) and
 * produces a report plus a Pending Ernesto Desk row. JJ decides there;
 * patches are applied only on his explicit instruction.
 */

interface Retro { file: string; content: string }

export default function SoffittaPage() {
    const [retros, setRetros] = useState<Retro[]>([]);
    const [open, setOpen] = useState<string | null>(null);
    const [running, setRunning] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [workLog, setWorkLog] = useState<string[]>([]);

    async function load() {
        const res = await fetch("/api/retro");
        if (res.ok) {
            const data = await res.json();
            setRetros(data.retros);
            if (data.retros.length > 0 && !open) setOpen(data.retros[0].file);
        }
    }
    useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

    async function run() {
        setRunning(true);
        setError(null);
        setNotice(null);
        setWorkLog([]);
        try {
            const res = await fetch("/api/retro", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ mode: "retro" }),
            });
            if (!res.ok) throw new Error(await res.text());
            const result = await res.json();
            setNotice(
                result.deskRowId
                    ? "Retrospettiva completata. Proposta archiviata anche sull'Ernesto Desk, in attesa: decidi tu lì."
                    : "Retrospettiva completata. Report salvato, ma la riga sul Desk non è stata creata: controlla i log."
            );
            await load();
            setOpen(null);
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setRunning(false);
        }
    }

    async function runOfficina() {
        setRunning(true);
        setError(null);
        setNotice(null);
        setWorkLog([]);
        try {
            const res = await fetch("/api/retro", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ mode: "officina" }),
            });
            if (!res.ok || !res.body) throw new Error(await res.text());
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split("\n");
                buffer = lines.pop() ?? "";
                for (const raw of lines) {
                    if (!raw.trim()) continue;
                    const ev = JSON.parse(raw) as { line?: string; done?: { prUrl: string | null; branch: string | null; applied: number; testsPassed: boolean }; error?: string };
                    if (ev.line) setWorkLog((l) => [...l, ev.line!]);
                    if (ev.error) setError(ev.error);
                    if (ev.done) {
                        setNotice(
                            ev.done.testsPassed
                                ? `Officina completa: ${ev.done.applied} modifiche in ${ev.done.branch}. ${ev.done.prUrl ? `PR pronta: ${ev.done.prUrl}` : "Apri la PR dal branch"}. Il merge è tuo.`
                                : "Officina: i test sono falliti nel branch. Non ho pubblicato niente, i dettagli sono nel report."
                        );
                    }
                }
            }
            await load();
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setRunning(false);
        }
    }

    return (
        <div className="pb-12">
            <PageHead
                title="La Soffitta"
                lead="Il sistema guarda i propri journal (verdetti dei critici, le tue correzioni, esiti d'impatto, errori, costi) e propone come migliorarsi. Solo proposte: finiscono sull'Ernesto Desk in attesa, nessuna patch si applica da sola."
            />
            <div className="max-w-4xl px-10 max-sm:px-5">
                <div className="mb-4 flex flex-wrap items-center gap-3">
                    <button
                        onClick={() => void runOfficina()}
                        disabled={running}
                        className="act-primary"
                        title="Analizza, propone, discute, applica in un branch, testa, apre la PR. Tu approvi solo il merge."
                    >
                        {running ? "Lavoro…" : "Officina (fino alla PR)"}
                    </button>
                    <button
                        onClick={() => void run()}
                        disabled={running}
                        className="act-outline"
                        title="Solo analisi e proposte, nessun branch"
                    >
                        Solo retrospettiva
                    </button>
                </div>
                {notice && <div className="notice notice-ok mb-4 whitespace-pre-wrap" role="status">{notice}</div>}
                {workLog.length > 0 && (
                    <div className="field-stone mb-6 space-y-1 p-4 font-mono text-[0.875rem]">
                        {workLog.map((l, i) => <p key={i}>{l}</p>)}
                    </div>
                )}
                {error && <div className="notice mb-4" role="alert">{error}</div>}

                {retros.length === 0 ? (
                    <p className="text-soft">Nessuna retrospettiva ancora: servono un po&apos; di run in archivio perché ci sia qualcosa da imparare.</p>
                ) : (
                    <div>
                        {retros.map((r) => (
                            <section key={r.file} className="border-t border-line">
                                <button
                                    onClick={() => setOpen(open === r.file ? null : r.file)}
                                    aria-expanded={open === r.file}
                                    className="flex min-h-12 w-full items-center justify-between text-left font-bold"
                                >
                                    {r.file.replace(/^retro-|\.md$/g, "")}
                                    <span className="font-semibold text-soft">{open === r.file ? "Chiudi" : "Apri"}</span>
                                </button>
                                {open === r.file && (
                                    <div className="max-h-[520px] overflow-y-auto pb-5 pt-1">
                                        <MarkdownBlock content={r.content} />
                                    </div>
                                )}
                            </section>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
