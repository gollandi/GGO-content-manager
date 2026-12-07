"use client";

import { SnapshotFreshness } from "../../components/SnapshotFreshness";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTransientStateFailure, retryAfterSeconds } from "../../lib/cancello/state-retry";
import Link from "next/link";
import PipelineHealthPanel from "../../components/PipelineHealthPanel";
import MarkdownBlock from "../../components/MarkdownBlock";
import AssetSheet from "../../components/cancello/AssetSheet";
import { Icon, PageHead, Sheet, useArmed } from "../../components/Ui";
import { dayLabel } from "../../lib/social/submission-state";
import { deskFamily, QUESTION_KINDS } from "../../lib/house/families";

/**
 * Le Questioni — the technical and organisational side of the house, kept
 * apart from the editorial gate so a hundred recommendations never bury one
 * clip waiting for a seal.
 *
 * Two registers on one page:
 *   1. Signals — what broke or went stale (read-only, from the house state).
 *   2. Questions — the desk rows of the question family, grouped by kind,
 *      answered in ink: approve, answer and send back, reject, done, delete.
 *
 * Decisions go through the same route as Il Cancello (target "desk"), so
 * the write path and its guards are one.
 */

type Decision = "approve" | "modify" | "reject" | "done" | "delete";

interface VideoRef { url: string; name: string; path: string; ageDays: number }
interface MediaRef { kind: "image" | "video"; url: string }
interface DeskRow {
    rowId: string; url: string; title: string; type: string; status: string | null;
    priority: string; due: string | null; correction: string; body: string; bodyComplete?: boolean;
    bodyLinks?: { label: string; href: string }[];
    videos: VideoRef[]; media?: MediaRef[];
}
interface ReviewState { readModel?: import("../../lib/cockpit/snapshots").SnapshotFreshness; desk: DeskRow[]; generatedAt: string; cached: boolean }

interface HouseSignals {
    night: { runs: number; attention: number; failed: { id: string; job: string | null; status: string | null; startedAt: string | null; summary: string }[]; lastProductiveAt: string | null; zeroOutputStreak: number } | null;
    runs: { active: number; failed: number };
    pif: { overdue: number; unlit: number; nextReviewDate: string | null; nextReviewInDays: number | null } | null;
    snapshot: { latestWeekOf: string | null; ageDays: number | null } | null;
    ambrogioPending: number | null;
    errors: string[];
}

const PRIORITY_RANK: Record<string, number> = { Urgent: 0, High: 0, Normal: 1, Low: 2 };
const FOLD_AFTER = 8;

function daysOverdue(due: string | null): number | null {
    if (!due) return null;
    const t = new Date(due).getTime();
    if (!Number.isFinite(t)) return null;
    const d = Math.floor((Date.now() - t) / 86_400_000);
    return d > 0 ? d : null;
}

function fmtWhen(iso: string | null): string {
    if (!iso) return "";
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return iso;
    return new Intl.DateTimeFormat("it-IT", { weekday: "short", hour: "2-digit", minute: "2-digit" }).format(d);
}

/* ── One question, answered in place ────────────────────────────────────── */

function QuestionRow({
    row,
    busy,
    onDecide,
}: {
    row: DeskRow;
    busy: boolean;
    onDecide: (row: DeskRow, decision: Decision, comment: string) => Promise<void>;
}) {
    const [open, setOpen] = useState(false);
    const [answer, setAnswer] = useState(row.correction ?? "");
    const [more, setMore] = useState(false);
    const overdue = daysOverdue(row.due);
    const urgent = row.priority === "Urgent" || row.priority === "High";
    const bodyComplete = row.bodyComplete === true;
    return (
        <li className="border-t border-line">
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                className="flex min-h-16 w-full items-center gap-4 py-3 text-left"
            >
                <span className="min-w-0 flex-1">
                    <span className="block text-[1.125rem] font-semibold">{row.title}</span>
                    <span className="block text-soft">
                        {[
                            urgent ? (row.priority === "Urgent" ? "Urgente" : "Priorità alta") : null,
                            row.due ? (overdue !== null ? `scaduta da ${overdue === 1 ? "un giorno" : `${overdue} giorni`}` : `entro ${dayLabel(row.due.slice(0, 10))}`) : null,
                            row.videos.length > 0 ? (row.videos.length === 1 ? "un video" : `${row.videos.length} video`) : null,
                            row.correction && !open ? "risposta abbozzata" : null,
                        ].filter(Boolean).join(", ")}
                    </span>
                </span>
                {(urgent || overdue !== null) && <Icon name={overdue !== null ? "clock" : "alert"} className="text-alarm" />}
                <Icon name="arrow" size={20} className={open ? "-rotate-90" : "rotate-90"} />
            </button>
            {open && (
                <div className="pb-7 pt-1">
                    {!bodyComplete && (
                        <p className="notice mb-3">Il testo qui è incompleto. Apri la domanda in Notion per leggerla per intero, oppure ricarica la coda.</p>
                    )}
                    {row.body ? (
                        <MarkdownBlock content={row.body} className="max-w-[70ch]" />
                    ) : bodyComplete ? (
                        <p className="text-soft">La domanda contiene solo il titolo.</p>
                    ) : null}
                    {row.bodyLinks && row.bodyLinks.length > 0 && (
                        <ul aria-label="Link nella domanda" className="mt-3 list-disc space-y-1 pl-5">
                            {row.bodyLinks.map(({ href, label }) => (
                                <li key={href}><a href={href} target="_blank" rel="noreferrer" className="underline break-words">{label}</a></li>
                            ))}
                        </ul>
                    )}
                    {row.url && <a href={row.url} target="_blank" rel="noreferrer" className="act-text mt-2">Apri in Notion</a>}
                    {/* A row with a clip is an editorial proposal and stands at the
                        gate; this is kept for the rare row that still carries one. */}
                    {(row.videos.length > 0 || (row.media?.length ?? 0) > 0) && <AssetSheet videos={row.videos} media={row.media} />}
                    <label className="label mt-5 max-w-[46rem]">
                        La tua risposta
                        <textarea
                            value={answer}
                            onChange={(e) => setAnswer(e.target.value)}
                            rows={3}
                            placeholder="Una riga basta"
                            className="field mt-1.5 font-normal"
                        />
                    </label>
                    <div className="mt-4 flex flex-wrap items-center gap-2.5">
                        <button type="button" disabled={busy || !bodyComplete} onClick={() => void onDecide(row, "approve", answer)} className="act-primary">
                            Approva sul Desk
                        </button>
                        <button
                            type="button"
                            disabled={busy || answer.trim().length === 0}
                            onClick={() => void onDecide(row, "modify", answer)}
                            className="act-outline"
                            title="Resta in sospeso: la risposta torna a chi ha chiesto"
                        >
                            Rispondi e rimanda
                        </button>
                        <button type="button" disabled={busy} onClick={() => setMore(true)} className="act-outline" aria-haspopup="dialog">
                            Altro…
                        </button>
                    </div>
                </div>
            )}
            {more && (
                <MoreActs row={row} busy={busy} onClose={() => setMore(false)}
                    onDecide={async (decision) => { await onDecide(row, decision, answer); setMore(false); }} />
            )}
        </li>
    );
}

const CLOSINGS: { decision: Decision; label: string; what: string; ask: string; yes: string }[] = [
    { decision: "reject", label: "Rifiuta", what: "Non si fa. La riga si chiude con la tua risposta, se l'hai scritta.", ask: "Rifiutare?", yes: "Sì, rifiuta" },
    { decision: "done", label: "Già fatto", what: "Fatto altrove: chiude la riga e non torna a chiedere.", ask: "Segnare come già fatto?", yes: "Sì, è già fatto" },
    { decision: "delete", label: "Elimina", what: "La toglie dalla scrivania. Non è reversibile.", ask: "Eliminare dalla scrivania?", yes: "Sì, elimina" },
];

/** The closings used now and then: chosen, then confirmed. */
function MoreActs({ row, busy, onClose, onDecide }: {
    row: DeskRow; busy: boolean; onClose: () => void; onDecide: (decision: Decision) => Promise<void>;
}) {
    const [chosen, setChosen] = useState<Decision | null>(null);
    const c = CLOSINGS.find((x) => x.decision === chosen);
    return (
        <Sheet title={c ? c.ask : "Altro"} lead={<p className="text-soft">{row.title}</p>} onClose={onClose}>
            {c ? <Confirm key={c.decision} what={c.what} yes={c.yes} busy={busy} onYes={() => void onDecide(c.decision)} onBack={() => setChosen(null)} /> : CLOSINGS.map((x) => (
                <button
                    key={x.decision}
                    type="button"
                    onClick={() => setChosen(x.decision)}
                    className={`-mx-3 block w-[calc(100%+1.5rem)] rounded-xl px-3 py-3 text-left hover:bg-stone ${x.decision === "delete" ? "mt-5" : ""}`}
                >
                    <span className={`block font-semibold ${x.decision === "delete" ? "text-alarm" : ""}`}>{x.label}</span>
                    <span className="block text-soft">{x.what}</span>
                </button>
            ))}
        </Sheet>
    );
}

function Confirm({ what, yes, busy, onYes, onBack }: { what: string; yes: string; busy: boolean; onYes: () => void; onBack: () => void }) {
    const armed = useArmed();
    return (
        <>
            <p>{what}</p>
            <div className="mt-6 grid gap-2">
                <button type="button" className="act-primary min-h-14" disabled={!armed || busy} onClick={onYes}>{busy ? "Un momento…" : yes}</button>
                <button type="button" className="act-text" onClick={onBack}>Torna indietro</button>
            </div>
        </>
    );
}

/* ── Page ───────────────────────────────────────────────────────────────── */

export default function QuestioniPage() {
    const [state, setState] = useState<ReviewState | null>(null);
    const [house, setHouse] = useState<HouseSignals | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [houseError, setHouseError] = useState<string | null>(null);
    const activeLoad = useRef<AbortController | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [toast, setToast] = useState<string | null>(null);
    const [gone, setGone] = useState<Record<string, true>>({});
    const [unfolded, setUnfolded] = useState<Record<string, true>>({});
    // Seconds until the desk is asked again, set only while the state is
    // being rebuilt or the service restarts.
    // An object, not a number: two equal waits in a row must still re-arm the timer.
    const [retry, setRetry] = useState<{ seconds: number } | null>(null);

    const load = useCallback(async (refresh = false) => {
        activeLoad.current?.abort();
        const controller = new AbortController();
        activeLoad.current = controller;
        const options = { cache: "no-store" as const, signal: controller.signal };
        const suffix = refresh ? "?refresh=1" : "";
        // Each panel commits as soon as it is ready. The house summary joins
        // several additional sources and must not hold back the questions.
        await Promise.all([
            (async () => {
                try {
                    setRetry(null);
                    const res = await fetch(`/api/review-dashboard/state${suffix}`, options);
                    if (!res.ok) {
                        const body = await res.json().catch(() => ({})) as { error?: string; code?: string };
                        if (!controller.signal.aborted && isTransientStateFailure(res.status, body)) {
                            setRetry({ seconds: retryAfterSeconds(res.headers.get("retry-after")) });
                        }
                        throw new Error(body.error ?? `Scrivania: ${res.status}`);
                    }
                    const data = await res.json() as ReviewState;
                    if (controller.signal.aborted) return;
                    setState(data);
                    setError(null);
                } catch (err) {
                    if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
                }
            })(),
            (async () => {
                try {
                    const res = await fetch(`/api/house/state${suffix}`, options);
                    if (!res.ok) throw new Error(`Segnali della casa: ${res.status}`);
                    const data = await res.json() as HouseSignals;
                    if (controller.signal.aborted) return;
                    setHouse(data);
                    setHouseError(null);
                } catch (err) {
                    if (controller.signal.aborted) return;
                    setHouse(null);
                    setHouseError(err instanceof Error ? err.message : String(err));
                }
            })(),
        ]);
    }, []);

    useEffect(() => {
        void load();
        return () => activeLoad.current?.abort();
    }, [load]);

    useEffect(() => {
        if (retry === null) return;
        const timer = setTimeout(() => { void load(); }, retry.seconds * 1000);
        return () => clearTimeout(timer);
    }, [retry, load]);

    useEffect(() => {
        if (!toast) return;
        const t = setTimeout(() => setToast(null), 3500);
        return () => clearTimeout(t);
    }, [toast]);

    const groups = useMemo(() => {
        const pending = (state?.desk ?? []).filter(
            (r) => r.status === "Pending" && deskFamily(r.type, r.videos.length > 0 || (r.media?.length ?? 0) > 0) === "question" && !gone[r.rowId]
        );
        const sortRows = (rows: DeskRow[]) =>
            [...rows].sort((a, b) => {
                const pa = PRIORITY_RANK[a.priority] ?? 1;
                const pb = PRIORITY_RANK[b.priority] ?? 1;
                if (pa !== pb) return pa - pb;
                return (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.title.localeCompare(b.title);
            });
        const known = new Set(QUESTION_KINDS.map((k) => k.type));
        const out = QUESTION_KINDS.map((k) => ({ ...k, rows: sortRows(pending.filter((r) => r.type === k.type)) }));
        const other = sortRows(pending.filter((r) => !known.has(r.type)));
        if (other.length) out.push({ type: "other", label: "Altro", verb: "da classificare", rows: other });
        return out.filter((g) => g.rows.length > 0);
    }, [state, gone]);

    const total = groups.reduce((n, g) => n + g.rows.length, 0);

    const decide = useCallback(
        async (row: DeskRow, decision: Decision, comment: string) => {
            if (decision === "modify" && comment.trim().length === 0) {
                setToast("Per rimandare serve una risposta.");
                return;
            }
            setBusyId(row.rowId);
            try {
                const res = await fetch("/api/review-dashboard/decision", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ rowId: row.rowId, decision, comment, target: "desk" }),
                });
                if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? `decisione ${res.status}`);
                if (decision !== "modify") setGone((g) => ({ ...g, [row.rowId]: true }));
                setToast(
                    decision === "approve" ? "Approvata."
                        : decision === "modify" ? "Risposta scritta, resta in sospeso."
                        : decision === "reject" ? "Rifiutata."
                        : decision === "done" ? "Segnata come già fatta."
                        : "Eliminata."
                );
                // The decision already fenced the server's snapshot: a plain
                // read is rebuilt from what changed. ?refresh=1 would force a
                // full crawl of every page and body.
                void load();
            } catch (err) {
                setToast(err instanceof Error ? err.message : String(err));
            } finally {
                setBusyId(null);
            }
        },
        [load]
    );

    /* Signals: read-only lines, each pointing where the fact is owned. */
    const signals = useMemo(() => {
        if (!house) return [];
        const out: { key: string; text: string; href: string; tone: "seal" | "sepia" }[] = [];
        const n = house.night;
        if (n && n.attention > 0) {
            out.push({
                key: "night",
                text: `${n.attention === 1 ? "Un lavoro da guardare" : `${n.attention} lavori da guardare`} nelle ultime 24 ore: ${n.failed.map((f) => `${f.job ?? "lavoro"} (${fmtWhen(f.startedAt)})`).slice(0, 4).join(", ")}`,
                href: "/#stanotte",
                tone: "seal",
            });
        }
        if (house.runs.failed > 0) {
            out.push({ key: "runs", text: house.runs.failed === 1 ? "Un lavoro avviato a mano è fallito" : `${house.runs.failed} lavori avviati a mano sono falliti`, href: "/casa-di-ernesto", tone: "seal" });
        }
        if (n && n.zeroOutputStreak >= 3) {
            out.push({ key: "zero", text: `${n.zeroOutputStreak} turni di produzione di fila senza risultato: la casa gira ma non produce`, href: "/#stanotte", tone: "sepia" });
        }
        if (house.pif && house.pif.overdue > 0) {
            out.push({ key: "pif", text: house.pif.overdue === 1 ? "Una revisione PIF scaduta" : `${house.pif.overdue} revisioni PIF scadute`, href: "/pif-tick?source=all&state=overdue", tone: "seal" });
        }
        if (house.snapshot && house.snapshot.ageDays !== null && house.snapshot.ageDays >= 15) {
            out.push({ key: "snap", text: `I numeri sono fermi da ${house.snapshot.ageDays} giorni`, href: "/portineria", tone: "sepia" });
        }
        for (const e of house.errors) out.push({ key: `err:${e}`, text: `Una fonte non risponde: ${e}`, href: "/", tone: "sepia" });
        return out;
    }, [house]);

    return (
        <div className="pb-12">
            <PageHead
                title={!state ? "Apro la scrivania…" : total === 0 ? "Nessuna questione in sospeso" : total === 1 ? "Una questione aspetta una risposta" : `${total} questioni aspettano una risposta`}
                lead={state ? <>Letto alle {new Date(state.generatedAt).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}<SnapshotFreshness value={state.readModel} /></> : undefined}
                action={<button onClick={() => void load(true)} className="act-quiet" type="button">Rileggi da Notion</button>}
            />

            {error && <p className="notice mx-10 mb-5 max-sm:mx-5" role="alert">{error}{retry !== null && ` Nuovo tentativo automatico tra ${retry.seconds} s.`}</p>}
            {toast && (
                <div role="status" className="fixed inset-x-4 bottom-6 z-[80] mx-auto w-fit max-w-xl rounded-xl bg-ink px-5 py-3.5 font-semibold text-white max-lg:bottom-[calc(5.5rem+env(safe-area-inset-bottom))]">
                    {toast}
                </div>
            )}

            {/* Questions first, by kind: they are what waits for an answer. */}
            <section aria-label="Dalla scrivania degli agenti">
                {!state ? (
                    <p className="px-10 text-soft max-sm:px-5">Leggo la scrivania…</p>
                ) : groups.length === 0 ? (
                    <p className="field-mint px-10 py-9 max-sm:px-5">Nessuna domanda, piano, richiesta o raccomandazione in sospeso.</p>
                ) : (
                    groups.map((g) => {
                        const isOpen = !!unfolded[g.type];
                        const visible = isOpen ? g.rows : g.rows.slice(0, FOLD_AFTER);
                        return (
                            <section key={g.type} className="field-rose px-10 pb-8 max-sm:px-5 first:pt-9">
                                <div className="max-w-4xl">
                                    <h2 className="document-title mb-3 text-[1.75rem]">{g.label} <span className="font-normal text-soft">{g.rows.length} {g.verb}</span></h2>
                                    <ul>
                                        {visible.map((row) => (
                                            <QuestionRow key={row.rowId} row={row} busy={busyId === row.rowId} onDecide={decide} />
                                        ))}
                                    </ul>
                                    {g.rows.length > FOLD_AFTER && (
                                        <button
                                            type="button"
                                            onClick={() => setUnfolded((u) => (isOpen ? (({ [g.type]: _, ...rest }) => rest)(u) : { ...u, [g.type]: true }))}
                                            className="act-text -ml-2"
                                        >
                                            {isOpen ? `Mostra solo le prime ${FOLD_AFTER}` : `Mostra tutte (${g.rows.length})`}
                                        </button>
                                    )}
                                </div>
                            </section>
                        );
                    })
                )}
            </section>

            {/* Signals: the technical side, read-only. */}
            <section className="max-w-4xl px-10 pt-9 max-sm:px-5" aria-labelledby="questioni-segnali">
                <h2 id="questioni-segnali" className="document-title mb-3 text-[1.75rem]">Segnali tecnici</h2>
                {houseError ? (
                    <p role="status" className="notice">{houseError}</p>
                ) : !house ? (
                    <p className="text-soft">Leggo lo stato della casa…</p>
                ) : signals.length === 0 ? (
                    <p className="text-soft">Nessun segnale: lavori puliti, revisioni in regola, numeri freschi.</p>
                ) : (
                    <ul>
                        {signals.map((sig) => (
                            <li key={sig.key} className="border-t border-line">
                                <Link href={sig.href} className="flex min-h-12 items-center gap-3 py-2.5 hover:underline">
                                    <Icon name="alert" className={sig.tone === "seal" ? "text-alarm" : "text-soft"} />
                                    <span className="min-w-0">{sig.text}</span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
                {house?.ambrogioPending ? (
                    <p className="mt-3 text-soft">
                        {house.ambrogioPending === 1 ? "Una proposta" : `${house.ambrogioPending} proposte`} di Ambrogio in attesa: si decidono nel{" "}
                        <Link href="/ambrogio" className="underline">suo studio</Link>, mai da qui.
                    </p>
                ) : null}
            </section>

            <PipelineHealthPanel />
        </div>
    );
}
