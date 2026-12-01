"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ContractView } from "../../lib/contracts/store";
import type { AcceptanceInput } from "../../lib/contracts/accept";

/**
 * The welcome a collaborator meets first: who we are and how we work, the
 * agreement section by section in plain English with the exact clauses
 * underneath, the whole text, and the signature. Used by the invitation
 * (/invito, where the password follows) and by /benvenuto (signed in, when the
 * agreement was not signed with the invitation or a new version arrived).
 *
 * The page records what the person did and when — ticks, sections read,
 * reaching the end, downloading — and sends it with the signature; the server
 * checks it against the text it rendered and records the time itself.
 */

const panel = "leading-relaxed";
const label = "label mb-2";

type Step = { kind: "welcome" } | { kind: "how" } | { kind: "card"; i: number } | { kind: "full" } | { kind: "sign" };

export interface OnboardingProps {
    view: ContractView;
    /** The last step's button: "invite" moves on to the password; "session" signs at once. */
    mode: "invite" | "session";
    onSigned: (acceptance: AcceptanceInput) => Promise<string | null>;
}

export default function Onboarding({ view, mode, onSigned }: OnboardingProps) {
    const [step, setStep] = useState<Step>({ kind: "welcome" });
    const [viewed, setViewed] = useState<{ key: string; at: string }[]>([]);
    const [reachedEndAt, setReachedEndAt] = useState<string | null>(null);
    const [downloadedAt, setDownloadedAt] = useState<string | null>(null);
    const [ticks, setTicks] = useState<(string | null)[]>(view.acceptance.checkboxes.map(() => null));
    const [typed, setTyped] = useState("");
    const [open, setOpen] = useState<number | null>(null);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const endRef = useRef<HTMLDivElement>(null);

    const total = view.cards.length + 4;
    const position = step.kind === "welcome" ? 1 : step.kind === "how" ? 2 : step.kind === "card" ? 3 + step.i : step.kind === "full" ? total - 1 : total;
    const seen = (key: string) => setViewed((v) => (v.some((x) => x.key === key) ? v : [...v, { key, at: new Date().toISOString() }]));

    useEffect(() => {
        if (step.kind !== "full" || reachedEndAt || !endRef.current) return;
        const io = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) setReachedEndAt(new Date().toISOString());
        });
        io.observe(endRef.current);
        return () => io.disconnect();
    }, [step, reachedEndAt]);

    const download = () => {
        const blob = new Blob([view.text], { type: "text/markdown;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${view.contractId}-v${view.version}.md`;
        a.click();
        URL.revokeObjectURL(a.href);
        setDownloadedAt((d) => d ?? new Date().toISOString());
    };

    const ready = view.signable && ticks.every(Boolean) && typed.trim().length > 1 && !!reachedEndAt;
    const sign = async () => {
        setBusy(true); setError("");
        try {
            const msg = await onSigned({
                contractId: view.contractId, version: view.version, sha256: view.sha256, acceptanceSha256: view.acceptanceSha256,
                typedName: typed, checkboxes: ticks.map((t) => ({ checkedAt: t! })), viewedSections: viewed, reachedEndAt, downloadedAt,
            });
            if (msg) setError(msg);
        } finally { setBusy(false); }
    };

    const nav = (back: Step | null, next: Step | null, nextLabel = "Avanti") => (
        <div className="mt-5 flex justify-between gap-3">
            {back ? <button type="button" className="act-quiet" onClick={() => setStep(back)}>Indietro</button> : <span />}
            {next && <button type="button" className="act-primary" onClick={() => setStep(next)}>{nextLabel}</button>}
        </div>
    );

    const body = useMemo(() => {
        switch (step.kind) {
            case "welcome":
                return (
                    <>
                        <h1 className="document-title text-[2rem]">Ti diamo il benvenuto</h1>
                        <p className="mt-3">{view.welcome}</p>
                        {nav(null, { kind: "how" }, "Inizia")}
                    </>
                );
            case "how":
                return (
                    <>
                        <div className={label}>Come lavoriamo</div>
                        <ul className="list-disc space-y-2 pl-5">{view.howWeWork.map((t) => <li key={t}>{t}</li>)}</ul>
                        <div className="mt-5 border-t border-line pt-4">
                            <div className={label}>Nel cockpit puoi</div>
                            <ul className="list-disc space-y-1 pl-5">
                                <li>rivedere la coda social e segnare i post pronti per JJ, o chiedere modifiche;</li>
                                <li>dare brief agli agenti della casa e impostare la strategia social;</li>
                                <li>suggerire risposte ai commenti su YouTube;</li>
                                <li>leggere i numeri e ogni pagina del sito;</li>
                                <li>caricare video.</li>
                            </ul>
                            <p className="mt-3"><strong>Cosa aspetta JJ:</strong> la pubblicazione, in ogni forma — un post, una risposta a un commento, una pagina del sito, una newsletter. Niente diventa pubblico senza il suo sì.</p>
                        </div>
                        {nav({ kind: "welcome" }, { kind: "card", i: 0 }, "Leggi l'accordo")}
                    </>
                );
            case "card": {
                const card = view.cards[step.i];
                const last = step.i === view.cards.length - 1;
                return (
                    <>
                        <div className={label}>L&apos;accordo · {step.i + 1} di {view.cards.length}</div>
                        <h2 className="document-title text-[1.5rem]">{card.title}</h2>
                        <p className="mt-3">{card.summary}</p>
                        <button type="button" className="act-text mt-2" onClick={() => setOpen(open === step.i ? null : step.i)} aria-expanded={open === step.i}>
                            {open === step.i ? "Nascondi la clausola completa" : "Leggi la clausola completa"}
                        </button>
                        {open === step.i && (
                            <div className="field-stone mt-2 max-h-[45vh] overflow-y-auto p-4">
                                {card.clauses.map((c) => (
                                    <div key={c.key} className="mb-3"><div className="font-semibold">{c.heading}</div><p className="whitespace-pre-wrap">{c.text}</p></div>
                                ))}
                            </div>
                        )}
                        <div className="mt-5 flex justify-between gap-3">
                            <button type="button" className="act-quiet" onClick={() => setStep(step.i === 0 ? { kind: "how" } : { kind: "card", i: step.i - 1 })}>Indietro</button>
                            <button type="button" className="act-primary" onClick={() => { seen(card.title); setOpen(null); setStep(last ? { kind: "full" } : { kind: "card", i: step.i + 1 }); }}>Ho capito</button>
                        </div>
                    </>
                );
            }
            case "full":
                return (
                    <>
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <div className={label}>L&apos;accordo completo · versione {view.version}</div>
                            <button type="button" className="act-outline" onClick={download}>Scarica una copia</button>
                        </div>
                        <div className="field-stone max-h-[60vh] overflow-y-auto whitespace-pre-wrap p-4" tabIndex={0} aria-label="L'accordo">
                            {view.text}
                            <div ref={endRef} aria-hidden="true">· fine dell&apos;accordo ·</div>
                        </div>
                        <p className="mt-2 text-soft">{reachedEndAt ? "Hai raggiunto la fine." : "Scorri fino alla fine per continuare."}</p>
                        <div className="mt-5 flex justify-between gap-3">
                            <button type="button" className="act-quiet" onClick={() => setStep({ kind: "card", i: view.cards.length - 1 })}>Indietro</button>
                            <button type="button" className="act-primary" disabled={!reachedEndAt} onClick={() => setStep({ kind: "sign" })}>Continua</button>
                        </div>
                    </>
                );
            case "sign":
                return (
                    <>
                        <h2 className="document-title text-[1.5rem]">{view.acceptance.heading}</h2>
                        {!view.signable && <p className="notice mt-3" role="status">{view.notSignableReason}</p>}
                        <div className="mt-3 space-y-3">
                            {view.acceptance.checkboxes.map((t, i) => (
                                <label key={i} className="flex min-h-11 items-start gap-3 py-1">
                                    <input type="checkbox" checked={!!ticks[i]} disabled={!view.signable}
                                        onChange={(e) => setTicks((x) => x.map((v, j) => (j === i ? (e.target.checked ? new Date().toISOString() : null) : v)))} />
                                    <span>{t}</span>
                                </label>
                            ))}
                        </div>
                        <label className="mt-4 block">
                            <span className="label">{view.acceptance.namePrompt}</span>
                            <input value={typed} onChange={(e) => setTyped(e.target.value)} disabled={!view.signable} autoComplete="name"
                                className="field mt-1.5" placeholder={view.signatoryName} />
                        </label>
                        <p className="mt-3">{view.acceptance.intent}</p>
                        {error && <p className="notice mt-3" role="alert">{error}</p>}
                        <div className="mt-5 flex justify-between gap-3">
                            <button type="button" className="act-quiet" onClick={() => setStep({ kind: "full" })}>Indietro</button>
                            <button type="button" className="act-primary" disabled={!ready || busy} onClick={sign}>
                                {mode === "invite" ? `${view.acceptance.button}, poi scegli una password` : view.acceptance.button}
                            </button>
                        </div>
                    </>
                );
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, open, reachedEndAt, ticks, typed, error, busy, view, mode, ready]);

    return (
        <div className="mx-auto max-w-2xl px-6 py-10 max-sm:px-5 max-sm:py-6">
            <div className="mb-6 h-2 w-full bg-stone" aria-hidden="true"><div className="h-2 bg-ink" style={{ width: `${(position / total) * 100}%` }} /></div>
            <section className={panel}>{body}</section>
        </div>
    );
}
