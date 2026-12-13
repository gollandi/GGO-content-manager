"use client";

import type { LinkedInDestination } from "../../lib/cancello/linkedin-destination";
import { SnapshotFreshness } from "../../components/SnapshotFreshness";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTransientStateFailure, retryAfterSeconds, STATE_RETRY_SECONDS } from "../../lib/cancello/state-retry";
import { capForSeal, deskFamily, gateCalendarIds, shadowedByCalendar, localToday, needsNewDate } from "../../lib/house/families";
import { useSession } from "next-auth/react";
import { latestMark } from "../../lib/cancello/notes";
import type { DeskRow, Decision, Entry, HandOff, ReviewState } from "../../lib/cancello/gate-types";
import { Icon, Sheet } from "../../components/Ui";
import SocialToday from "../../components/cancello/SocialToday";
import { DocumentStage, DocumentSide, NextStrip } from "../../components/cancello/Document";
import type { MetaDestination } from "../../lib/cancello/meta-destinations";
import { NoteSheet, OtherSheet, PublishSheet } from "../../components/cancello/GateSheets";

/**
 * IL CANCELLO — one decision at a time.
 *
 * The stage shows the thing itself at full size on a neutral ground; beside
 * it, where and when it goes out, what people said about it, and two acts:
 * approve (which opens a confirmation) and send back with a note. The other
 * three closings sit behind "Altro". On a phone the same order stacks and the
 * acts stay under the thumb.
 *
 * The social media manager opens on her own page (SocialToday) and reads a
 * post in the same layout, with the three acts her role has.
 */

/** How long a decided row keeps its mark: a reworked one must not come back still wearing it. */
const ACT_MARK_MS = 12 * 3_600_000;

type SheetName = "publish" | "note" | "other" | "queue";

const STATE_WORD: Record<string, string> = {
    Draft: "Bozza", "In Production": "In lavorazione", "In production": "In lavorazione", Review: "Aspetta JJ",
    Approved: "Approvato", Scheduled: "Programmato",
};

function whenLabel(iso: string): string {
    const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short" });
}

/** Report the publisher hand-off — never "sent" for what did not. */
function describeHandOff(send: HandOff | undefined): string {
    if (!send) return "Approvato";
    if (send.outcome === "awaiting-staging") return "Approvato: parte da solo appena i post sono preparati in Sanity";
    if (send.outcome === "not-approved") return "La riga non è approvata: niente da consegnare";
    if (send.outcome === "handed-off") {
        const studio = send.posts.some((p) => p.detail?.includes("not published in Studio")) ? " · Studio NON aggiornato" : " · pubblicato in Studio";
        return (send.calendarStatus === "Published" ? "Pubblicato sul canale" : "In coda per la pubblicazione") + studio + " · argomento chiuso";
    }
    const problems = send.posts.filter((p) => p.outcome !== "sent" && p.outcome !== "already-sent");
    return `Consegna incompleta: ${problems.map((p) => p.outcome === "stuck" && p.detail ? p.detail : `${p.sanityId.replace(/^social-[0-9a-f-]+-/, "")} ${p.outcome}${p.detail ? ` (${p.detail})` : ""}`).join("; ")}`;
}

function daysUntil(due: string | null): number | null {
    if (!due) return null;
    const t = new Date(due).getTime();
    if (!Number.isFinite(t)) return null;
    return Math.floor((Date.now() - t) / 86_400_000);
}

/** A social post in Review whose publish day is already behind us. */
function slotPassed(entry: { family: string; dueDays: number | null }): boolean {
    return entry.family === "Social" && entry.dueDays !== null && entry.dueDays > 0;
}

export default function ReviewPage() {
    // The social media manager sees the social rows only, and speaks on them
    // (comment, ready for JJ, send back); the seal and every closing act stay
    // JJ's. The server enforces this; the page only stops offering what
    // would be refused.
    const { data: session, status: sessionStatus } = useSession();
    const isSocial = session?.user?.role === "social";
    /**
     * The register speaks Italian to everyone (JJ, 27/11/2026). The first
     * form is addressed to JJ, who seals; the second to the social media
     * manager, who checks, comments and asks for changes but never seals.
     */
    const tr = useCallback((jj: string, social: string) => (isSocial ? social : jj), [isSocial]);
    // load() reads the language through a ref, so a session resolving after
    // the first read does not trigger a second one.
    const trRef = useRef(tr);
    trRef.current = tr;
    const [state, setState] = useState<ReviewState | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busyKey, setBusyKey] = useState<string | null>(null);
    const [notes, setNotes] = useState<Record<string, string>>({});
    /** Per-entry publish-date overrides: JJ corrects the proposed date before sealing. */
    const [dates, setDates] = useState<Record<string, string>>({});
    const [linkedinDestination, setLinkedinDestination] = useState<LinkedInDestination | "">("");
    const [toast, setToast] = useState<string | null>(null);
    const [openKey, setOpenKey] = useState<string | null>(null);
    const [landed, setLanded] = useState<{ entry: Entry; act: { decision: Decision; at: number; problem?: string } } | null>(null);
    // While an act is on its way the page stays where it is: its answer must
    // never land on, or unlock, another post.
    const inFlight = useRef(false);
    const [refreshes, setRefreshes] = useState(0);
    const [acting, setActing] = useState<Entry | null>(null);
    /**
     * The sheet open over the post, and the post it was opened for: if the
     * queue is re-read underneath and another post takes its place, the sheet
     * goes rather than confirm something JJ was not shown.
     */
    const [sheet, setSheet] = useState<{ name: SheetName; key: string } | null>(null);
    /**
     * The acts ledger. Every act JJ performs is recorded here the moment the
     * server confirms it, and rendered on the register line and the document
     * — seal pressed, stamp struck, line voided — until the source itself
     * catches up. It also makes the act unrepeatable: one act per entry.
     * Session-persisted so a reload does not blank the marks.
     */
    const [acted, setActed] = useState<Record<string, { decision: Decision; at: number }>>({});

    useEffect(() => {
        try {
            const raw = sessionStorage.getItem("cancello-acts");
            if (raw) setActed(JSON.parse(raw));
        } catch { /* a blank ledger is a valid ledger */ }
    }, []);

    const recordAct = useCallback((key: string, decision: Decision) => {
        setActed((current) => {
            const next = { ...current, [key]: { decision, at: Date.now() } };
            try { sessionStorage.setItem("cancello-acts", JSON.stringify(next)); } catch { /* best effort */ }
            return next;
        });
    }, []);

    // Seconds until the next automatic read, set only when the server says
    // the state is still being rebuilt (503 CANCELLO_STATE_TIMEOUT).
    // An object, not a number: two equal waits in a row must still re-arm the timer.
    const [retry, setRetry] = useState<{ seconds: number } | null>(null);

    // Only the latest read may speak: an older one landing late (a retry
    // overtaken by "Rileggi" or by the read after an act) is ignored.
    const readSeq = useRef(0);

    const load = useCallback(async (refresh = false) => {
        const mine = ++readSeq.current;
        const current = () => mine === readSeq.current;
        setError(null);
        setRetry(null);
        let res: Response;
        try {
            res = await fetch(`/api/review-dashboard/state${refresh ? "?refresh=1" : ""}`, { cache: "no-store" });
        } catch {
            if (!current()) return;
            setError(trRef.current("Review dashboard non raggiungibile.", "Non riesco a raggiungere la coda."));
            setRetry({ seconds: STATE_RETRY_SECONDS });
            return;
        }
        if (!res.ok) {
            // A proxy error page (502/504 while the service restarts) is not JSON.
            const data = await res.json().catch(() => ({})) as { error?: string; code?: string };
            if (!current()) return;
            setError(trRef.current(data.error ?? `Review dashboard non disponibile (${res.status})`, "La coda al momento non è disponibile."));
            if (isTransientStateFailure(res.status, data)) {
                setRetry({ seconds: retryAfterSeconds(res.headers.get("retry-after")) });
            }
            return;
        }
        let data: ReviewState;
        try {
            data = await res.json() as ReviewState;
        } catch {
            // A body cut off mid-restart: say so and ask again, never render it.
            if (!current()) return;
            setError(trRef.current("Review dashboard: risposta incompleta.", "La coda ha risposto a metà: riprovo."));
            setRetry({ seconds: STATE_RETRY_SECONDS });
            return;
        }
        if (!current()) return;
        // No setError(null) here: an act's own error set while this read was
        // in flight must stay; the clear at the start of load() is enough.
        setState(data);
    }, []);

    useEffect(() => { void load(); }, [load]);

    useEffect(() => {
        if (retry === null) return;
        const timer = setTimeout(() => { void load(); }, retry.seconds * 1000);
        return () => clearTimeout(timer);
    }, [retry, load]);

    useEffect(() => {
        if (!state) return;
        setActed((current) => {
            const live = new Set(openable.map((e) => e.key));
            const kept = Object.fromEntries(Object.entries(current).filter(([k, a]) => live.has(k) && Date.now() - a.at < ACT_MARK_MS));
            if (Object.keys(kept).length !== Object.keys(current).length) {
                try { sessionStorage.setItem("cancello-acts", JSON.stringify(kept)); } catch { /* best effort */ }
                return kept;
            }
            return current;
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state]);

    /* ── The register's lines ─────────────────────────────────────────────── */

    const allEntries = useMemo<Entry[]>(() => {
        if (!state) return [];
        const wallIds = new Set(state.wall.map((row) => row.rowId));
        const fromDesk = (row: DeskRow): Entry => ({
            key: `desk:${row.rowId}`,
            rowId: row.rowId,
            target: "desk",
            family: "Desk",
            title: row.title,
            stateLabel: row.priority ? `${row.priority} · ${row.type}` : row.type,
            dueDays: daysUntil(row.due),
            hasMedia: row.videos.length > 0 || (row.media?.length ?? 0) > 0,
            notionUrl: row.url,
            desk: row
        });
        // Only the editorial family stands at this gate: what is to be
        // published, cut or captioned. Questions, plans and recommendations
        // are answered at Le Questioni, never sealed here.
        const carries = (row: DeskRow) => row.videos.length > 0 || (row.media?.length ?? 0) > 0;
        const gateIds = gateCalendarIds(state.calendar);
        // A desk row that re-offers a Calendar row already listed below is
        // shown once, as that Calendar row.
        const editorial = (row: DeskRow) => deskFamily(row.type, carries(row)) === "editorial" && !shadowedByCalendar(row, gateIds);
        return [
            ...state.wall.filter(editorial).map(fromDesk),
            ...state.calendar
                .filter((row) => row.status === "Review")
                .map((row): Entry => ({
                    key: `calendar:${row.rowId}`,
                    rowId: row.rowId,
                    target: "calendar",
                    family: "Social",
                    title: row.title,
                    // The slot date is shown, and a passed slot ages like any
                    // overdue item: a Review row whose day is gone is stale.
                    stateLabel: [row.orderedBy === "JJ" ? tr("Ordine JJ", "Ordine di JJ") : null, row.contentType, row.platforms, row.date]
                        .filter(Boolean).join(" · ") || "Social",
                    dueDays: daysUntil(row.date),
                    hasMedia: row.media.length > 0,
                    notionUrl: row.url,
                    mark: latestMark(row.notes ?? ""),
                    calendar: row
                })),
            // Approved and staged, not yet in Buffer. Since 27 November JJ's
            // approval sends every row by itself, so a row here is either on its
            // way (the next Buffer sweep sends it) or one approved under the old
            // rule, which waits for "Invia".
            ...state.calendar
                .filter((row) => row.status === "Approved" && Boolean(row.sanitySync))
                .map((row): Entry => ({
                    key: `buffer:${row.rowId}`,
                    rowId: row.rowId,
                    target: "calendar",
                    family: "Buffer",
                    title: row.title,
                    stateLabel: ["Approvato · in attesa di consegna",
                        row.contentType, row.platforms, row.date].filter(Boolean).join(" · "),
                    dueDays: daysUntil(row.date),
                    hasMedia: row.media.length > 0,
                    notionUrl: row.url,
                    calendar: row
                })),
            ...state.desk
                .filter((row) => row.status === "Pending" && !wallIds.has(row.rowId) && editorial(row))
                .map(fromDesk),
            // Only a written patch is JJ's to seal. A proposal with no patch
            // is Edmondo's work in progress and is listed under the register.
            ...state.website
                .filter((row) => row.patch && row.patchState !== "stale")
                .map((row): Entry => ({
                    key: `website:${row.rowId}`,
                    rowId: row.rowId,
                    target: "website",
                    family: "Website",
                    title: row.title,
                    // A draft already staged opens like any document — the change
                    // is read HERE, not on Notion; only the final publish lives
                    // in Sanity Studio.
                    stateLabel: row.patch
                        ? row.patchState === "awaiting-publish" ? "Bozza in Sanity, da pubblicare" : "Patch pronta"
                        : `${row.proposals.length === 1 ? "Una proposta" : `${row.proposals.length} proposte`} · nessuna patch`,
                    dueDays: null,
                    hasMedia: false,
                    notionUrl: row.url,
                    website: row
                }))
        ];
    }, [state, tr]);
    // JJ's register shows at most SEAL_CAP acts; the rest wait in a queue
    // listed under it (JJ, 27/11/2026). The collaborator's queue is unchanged.
    // A website draft already in Sanity has no act left here, so it takes none
    // of the five places (the house state counts it out too): it stays
    // readable, apart. Every row in the queue opens here like the five.
    const { entries, held, drafts } = useMemo(() => {
        const none = [] as Entry[];
        if (isSocial) return { entries: allEntries.filter((e) => e.family === "Social"), held: none, drafts: none };
        const inStudio = (e: Entry) => e.website?.patchState === "awaiting-publish";
        const pool = allEntries.filter((e) => !inStudio(e)).map((e) => ({ ...e, priority: e.desk?.priority ?? null }));
        // One already decided gives up its place (a Desk row sent back stays
        // Pending at the source), so the next always rises.
        const split = capForSeal(pool.filter((e) => !acted[e.key]));
        return { entries: split.shown as Entry[], held: [...split.held, ...pool.filter((e) => acted[e.key])] as Entry[], drafts: allEntries.filter(inStudio) };
    }, [allEntries, isSocial, acted]);
    const openable = useMemo(() => [...entries, ...held, ...drafts], [entries, held, drafts]);

    // JJ lands on the first post still to decide; a collaborator on her page.
    // A decided one stays in view, with what happened to it, until JJ moves
    // on: the next publish button never slides under a finger by itself.
    const chosen = openable.find((e) => e.key === openKey) ?? null;
    const open = landed?.entry ?? acting ?? chosen ?? (isSocial ? null : entries.find((e) => !acted[e.key]) ?? entries[0] ?? null);
    // The open post lives in the address, so Back closes it and Oggi can link to it.
    useEffect(() => {
        const read = () => {
            if (inFlight.current) return;
            let key = "";
            try { key = decodeURIComponent(window.location.hash.slice(1)); } catch { /* a mangled link opens nothing */ }
            setLanded(null);
            setOpenKey(key || null);
        };
        read();
        window.addEventListener("hashchange", read);
        window.addEventListener("popstate", read);
        return () => { window.removeEventListener("hashchange", read); window.removeEventListener("popstate", read); };
    }, []);
    const show = useCallback((key: string | null) => {
        if (inFlight.current) return;
        setSheet(null);
        setError(null);
        setLanded(null);
        setOpenKey(key);
        window.history.pushState(null, "", key ? `#${encodeURIComponent(key)}` : window.location.pathname);
        window.scrollTo?.({ top: 0 });
    }, []);

    const pendingEntries = entries.filter((e) => !acted[e.key]);

    const laterSections = useMemo(() => {
        if (!state) return [];
        return [
            // The website and the desk are JJ's: the social media manager's
            // queue shows the social calendar only.
            ...(isSocial ? [] : [{
                label: "Sito, ci lavora Edmondo",
                rows: state.website
                    .filter((r) => (!r.patch && r.proposals.length > 0) || r.patchState === "stale")
                    .map((r) => ({ key: `w:${r.rowId}`, title: r.title, state: r.patchState === "stale" ? tr("patch su versione vecchia", "patch su versione vecchia") : `${r.proposals.length}`, url: r.url }))
            }]),
            {
                label: tr("In lavorazione adesso", "In lavorazione adesso"),
                rows: [
                    ...state.calendar
                        .filter((r) => r.status === "In Production" || r.status === "Draft")
                        .map((r) => ({ key: `c:${r.rowId}`, title: r.title, state: STATE_WORD[r.status ?? ""] ?? r.status ?? "", url: r.url })),
                    ...(isSocial ? [] : state.desk)
                        .filter((r) => r.status === "In production" && deskFamily(r.type, r.videos.length > 0 || (r.media?.length ?? 0) > 0) === "editorial")
                        .map((r) => ({ key: `d:${r.rowId}`, title: r.title, state: STATE_WORD[r.status ?? ""] ?? r.status ?? "", url: r.url }))
                ]
            },
            ...(isSocial ? [] : [{
                label: "Approvati, in attesa di uno spazio",
                rows: state.desk
                    .filter((r) => r.status === "Approved" && deskFamily(r.type, r.videos.length > 0 || (r.media?.length ?? 0) > 0) === "editorial")
                    .map((r) => ({ key: `d:${r.rowId}`, title: r.title, state: "Approvato", url: r.url }))
            }]),
            {
                label: tr("Programmati", "Programmati"),
                rows: state.calendar
                    .filter((r) => r.status === "Scheduled")
                    .map((r) => ({ key: `c:${r.rowId}`, title: r.title, state: r.date ? whenLabel(r.date) : "Programmato", url: r.url }))
            }
        ];
    }, [state, tr, isSocial]);

    /* ── Acts ─────────────────────────────────────────────────────────────── */

    function setNote(key: string, value: string) {
        setNotes((current) => ({ ...current, [key]: value }));
    }

    async function decide(
        entry: Entry,
        decision: Decision,
        comment: string,
        opts: { date?: string; sanityId?: string; verdict?: "sent" | "not-sent"; linkedinDestination?: LinkedInDestination | ""; metaDestinations?: MetaDestination[] } = {}
    ) {
        if ((decision === "modify" || decision === "comment" || decision === "request") && !comment.trim()) {
            setError(isSocial ? "Scrivi cosa va cambiato: la nota resta sul post." : entry.target === "website"
                ? "Scrivi cosa va cambiato: la nota va a Edmondo."
                : "Scrivi cosa va cambiato: la nota va a Ernesto.");
            return;
        }
        if (decision === "settle" && !window.confirm(opts.verdict === "sent"
            ? "Hai trovato il post in coda, programmato, in pubblicazione o pubblicato su Buffer o RobinReach? Una bozza non conta."
            : "Hai verificato su Buffer e RobinReach che il post non è in coda, programmato, in pubblicazione o pubblicato? Potrà essere inviato di nuovo."
        )) return;

        if (inFlight.current) return;
        inFlight.current = true;
        // A read already on its way describes the queue before this act.
        readSeq.current += 1;
        setRetry(null);
        setActing(entry);
        setBusyKey(entry.key);
        setOpenKey(entry.key);
        // Let go once, as soon as the answer is in: the re-read that follows may be slow.
        let held = true;
        const letGo = () => {
            if (!held) return;
            held = false;
            inFlight.current = false;
            setActing(null);
            setBusyKey(null);
        };
        setError(null);
        try {
            const res = await fetch("/api/review-dashboard/decision", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                    rowId: entry.rowId, decision, comment, target: entry.target,
                    ...(opts.date ? { date: opts.date } : {}),
                    ...(opts.linkedinDestination ? { linkedinDestination: opts.linkedinDestination } : {}),
                    ...(opts.metaDestinations ? { metaDestinations: opts.metaDestinations } : {}),
                    ...(decision === "settle" ? { sanityId: opts.sanityId, verdict: opts.verdict } : {}),
                }),
            });
            const result = await res.json();
            if (!res.ok || !result.ok) {
                // The social view says what happened in plain words; a raw
                // server or Notion message is for JJ's register only.
                throw new Error(isSocial
                    ? (res.status === 403 && result.error ? result.error : "Non salvato. Riprova tra un momento.")
                    : result.error ?? "Decisione non salvata");
            }
            // A note is not a decision: the row stays open for more acts.
            if (decision === "comment" || decision === "ready" || decision === "request") {
                setNote(entry.key, "");
                setSheet(null);
                setToast(decision === "ready" ? "Segnato pronto per JJ" : decision === "request" ? "Modifiche chieste: JJ lo vedrà" : "Nota aggiunta");
                setTimeout(() => setToast(null), 2600);
                letGo();
                await load();
                return;
            }
            if (decision === "settle") {
                setToast(result.detail ?? (result.send?.outcome === "handed-off" ? describeHandOff(result.send)
                    : opts.verdict === "sent" ? "Segnato come uscito" : "Segnato come non uscito: si può inviare di nuovo"));
                setTimeout(() => setToast(null), 6000);
                letGo();
                await load();
                return;
            }
            // A hand-off that did not complete is not "Consegnato": the row
            // keeps its buttons, and the message says what is missing.
            const incomplete = decision === "send" && result.send?.outcome !== "handed-off";
            if (!incomplete) {
                recordAct(entry.key, decision);
                // Approved is not delivered: a hand-off that stopped halfway stays on the post, not only in a toast.
                const halfway = decision === "approve" && result.send && !["handed-off", "awaiting-staging"].includes(result.send.outcome);
                setLanded({ entry, act: { decision, at: Date.now(), ...(halfway ? { problem: describeHandOff(result.send) } : {}) } });
                setNotes(({ [entry.key]: _spent, ...rest }) => rest);
            }
            // The act stood; only its note did not fit. Say so where JJ looks.
            const skipped = result.noteSkipped ? " · nota NON salvata" : "";
            const message = (
                decision === "send" || (decision === "approve" && result.send)
                    ? describeHandOff(result.send)
                    : decision === "approve"
                    ? (result.awaitingSecondFlip ? "Approvato: quando i post sono pronti resta «Invia»" : "Approvato")
                    : decision === "modify" ? "Rimandato con la nota"
                    : decision === "done" ? "Chiuso: non tornerà a chiedere"
                    : decision === "delete" ? "Eliminato: non tornerà nel Cancello"
                    : "Rifiutato"
            );
            setToast(message + skipped);
            setTimeout(() => setToast(null), result.send?.outcome === "partial" ? 12000 : decision === "send" ? 6000 : 2600);
            setSheet(null);
            // The post stays open: the act is seen to have landed before the next.
            // No forced full re-read: the act already fenced the server's
            // snapshot, so this read is rebuilt from what changed.
            letGo();
                await load();
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            letGo();
        }
    }

    /* ── Render ───────────────────────────────────────────────────────────── */

    // Until the session is known the page cannot tell JJ's queue from the
    // collaborator's; showing JJ's (with its publish act) to a collaborator,
    // even for a moment, would offer acts the server then refuses.
    if (sessionStatus === "loading") {
        return <p className="p-10 text-soft">Apro…</p>;
    }

    const waiting = pendingEntries.length;
    const heading = !state
        ? error ? tr("Il Cancello non si apre", "Non riesco a caricare la coda") : tr("Apro Il Cancello…", "Apro la coda…")
        : waiting === 0
            ? tr("Niente aspetta una tua decisione", "Nessun post in attesa di revisione")
            : waiting === 1
                ? tr("Una cosa aspetta una tua decisione", "Un post è in attesa di revisione")
                : tr(`${waiting} cose aspettano una tua decisione`, `${waiting} post sono in attesa di revisione`);

    const problem = error && (
        <div className="notice flex gap-3" role="alert">
            <Icon name="alert" className="mt-0.5" />
            <p>
                {error}
                {retry !== null && (isSocial ? ` Riprovo tra ${retry.seconds} s.` : ` Nuovo tentativo automatico tra ${retry.seconds} s.`)}
            </p>
        </div>
    );

    const freshness = state && (
        <p className="text-soft">
            Letto alle {new Date(state.generatedAt).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}
            {!isSocial && <SnapshotFreshness value={state.readModel} />}
        </p>
    );

    const reload = (
        <button onClick={() => { setRefreshes((n) => n + 1); void load(true); }} className="act-quiet" type="button">
            {tr("Rileggi da Notion", "Aggiorna")}
        </button>
    );

    const toastLine = toast && (
        <div role="status" className="fixed inset-x-4 bottom-6 z-[80] mx-auto w-fit max-w-xl rounded-xl bg-ink px-5 py-3.5 font-semibold text-white max-lg:bottom-[calc(5.5rem+env(safe-area-inset-bottom))]">
            {toast}
        </div>
    );

    /* The collaborator's own page. */
    if (isSocial && !open) {
        return (
            <>
                <SocialToday
                    heading={heading}
                    problem={problem}
                    freshness={freshness}
                    reload={reload}
                    loading={!state}
                    failed={Boolean(error) && !state}
                    refreshes={refreshes}
                    entries={entries}
                    later={laterSections}
                    onOpen={show}
                />
                {toastLine}
            </>
        );
    }

    /* Nothing to decide, or nothing read yet. */
    if (!open) {
        const hasQueue = held.length > 0 || drafts.length > 0 || laterSections.some(({ rows }) => rows.length > 0);
        return (
            <>
                <div className={`flex flex-col ${hasQueue ? "" : "min-h-[100dvh]"} ${state ? "field-mint" : ""}`}>
                    <header className="flex flex-1 flex-col justify-center gap-5 px-10 py-12 max-sm:px-5">
                        <h1 className="document-title max-w-[14ch] text-[3.25rem] max-sm:text-[2.25rem]">{heading}</h1>
                        {problem}
                        {hasQueue && <p className="max-w-[36rem]">Cerca tra le bozze e le altre lavorazioni della coda.</p>}
                        <div className="flex flex-wrap items-center gap-4">{reload}{freshness}</div>
                    </header>
                </div>
                {hasQueue && (
                    <section className="mx-auto max-w-3xl px-10 py-10 max-sm:px-5" aria-label="Tutta la coda">
                        <QueueContents entries={entries} held={held} drafts={drafts} later={laterSections} acted={acted} openKey="" onOpen={show} />
                    </section>
                )}
                {toastLine}
            </>
        );
    }

    const act = landed?.act ?? acted[open.key];
    const plannedDate = dates[open.key] ?? (open.calendar?.date ? open.calendar.date.slice(0, 10) : "");
    const needsDate = Boolean(open.calendar) && needsNewDate({ proposed: open.calendar?.date ?? null, planned: plannedDate });
    const next = pendingEntries.find((e) => e.key !== open.key) ?? null;
    const busy = busyKey === open.key;
    // The Desk's Correction is JJ's own latest instruction and is overwritten
    // by the next: it is offered for editing, so a short note cannot erase it.
    const note = notes[open.key] ?? (open.target === "desk" ? open.desk?.correction ?? "" : "");
    const closeSheet = () => { if (!inFlight.current) setSheet(null); };
    const sheetName = sheet?.key === open.key ? sheet.name : null;
    const openSheet = (name: SheetName) => { setOpenKey(open.key); setError(null); setLinkedinDestination(""); setSheet({ name, key: open.key }); };

    return (
        <>
            <h1 className="sr-only">{heading}</h1>
            <div className="grid min-h-[100dvh] grid-cols-[minmax(0,1fr)_minmax(24rem,28.25rem)] max-lg:block max-lg:min-h-0">
                <section className="field-neutral sticky top-0 flex h-[100dvh] min-w-0 flex-col max-lg:static max-lg:h-auto" aria-label="La proposta">
                    {isSocial && (
                        <button type="button" onClick={() => show(null)} className="flex min-h-14 w-fit flex-none items-center gap-2 px-6 font-semibold hover:underline">
                            <Icon name="back" /> Torna a Oggi
                        </button>
                    )}
                    <DocumentStage key={open.key} entry={open} />
                    {!isSocial && (
                        <NextStrip
                            entries={entries}
                            openKey={open.key}
                            acted={acted}
                            decided={Boolean(landed)}
                            onOpen={show}
                            onAll={() => openSheet("queue")}
                        />
                    )}
                </section>

                <DocumentSide
                    entry={open}
                    isSocial={isSocial}
                    act={act}
                    busy={busy}
                    problem={problem}
                    plannedDate={plannedDate}
                    note={note}
                    onNote={(value) => setNote(open.key, value)}
                    onDecide={(decision, opts) => void decide(open, decision, decision === "settle" ? "" : note, opts)}
                    onPublish={() => openSheet("publish")}
                    onNoteSheet={() => openSheet("note")}
                    onOther={() => openSheet("other")}
                    next={next}
                    onOpen={show}
                />
            </div>

            {sheetName === "publish" && (
                <PublishSheet
                    key={open.key}
                    entry={open}
                    busy={busy}
                    error={error}
                    plannedDate={plannedDate}
                    needsDate={needsDate}
                    minDate={localToday()}
                    onDate={(value) => setDates((current) => ({ ...current, [open.key]: value }))}
                    note={note}
                    onNote={(value) => setNote(open.key, value)}
                    onClose={closeSheet}
                    linkedinDestination={linkedinDestination}
                    onLinkedInDestination={setLinkedinDestination}
                    onConfirm={(metaDestinations) => void (open.family === "Buffer"
                        ? decide(open, "send", note, { linkedinDestination })
                        : decide(open, "approve", note, {
                            ...(open.target === "calendar" && plannedDate ? { date: plannedDate } : {}),
                            linkedinDestination, metaDestinations,
                        }))}
                />
            )}
            {sheetName === "note" && (
                <NoteSheet
                    entry={open}
                    busy={busy}
                    error={error}
                    note={note}
                    standing={open.desk?.correction ?? ""}
                    onNote={(value) => setNote(open.key, value)}
                    onClose={closeSheet}
                    onSend={(value) => void decide(open, "modify", value)}
                />
            )}
            {sheetName === "other" && (
                <OtherSheet
                    entry={open}
                    busy={busy}
                    error={error}
                    note={note}
                    onNote={(value) => setNote(open.key, value)}
                    onClose={closeSheet}
                    onDecide={(decision) => void decide(open, decision, note)}
                />
            )}
            {sheetName === "queue" && (
                <Sheet title="Tutta la coda" lead={<div className="flex flex-wrap items-center gap-3">{freshness}{reload}</div>} onClose={closeSheet}>
                    {problem && <div className="mb-5">{problem}</div>}
                    <QueueContents entries={entries} held={held} drafts={drafts} later={laterSections} acted={acted} openKey={open.key} onOpen={show} onClose={closeSheet} />
                </Sheet>
            )}
            {toastLine}
        </>
    );
}

type Later = { label: string; rows: { key: string; title: string; state: string; url: string }[] }[];

const searchableTitle = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("it-IT");

function QueueContents({ entries, held, drafts, later, acted, openKey, onOpen, onClose }: {
    entries: Entry[]; held: Entry[]; drafts: Entry[]; later: Later;
    acted: Record<string, { decision: Decision; at: number }>; openKey: string; onOpen: (key: string) => void; onClose?: () => void;
}) {
    const [query, setQuery] = useState("");
    const words = searchableTitle(query.trim()).split(/\s+/).filter(Boolean);
    const searching = words.length > 0;
    const matches = (row: { title: string }) => {
        const title = searchableTitle(row.title);
        return words.every((word) => title.includes(word));
    };
    const first = entries.filter(matches);
    const rest = held.filter(matches);
    const inStudio = drafts.filter(matches);
    const laterMatches = later.map(({ label, rows }) => ({ label, rows: rows.filter(matches) }));
    const count = first.length + rest.length + inStudio.length + laterMatches.reduce((n, section) => n + section.rows.length, 0);
    const waitingHeld = held.filter((e) => !acted[e.key]).length;
    const heldTitle = searching ? "Dalla coda completa" : waitingHeld === 0 ? "Già decise" : waitingHeld === 1 ? "Un'altra in coda" : `Altre ${waitingHeld} in coda`;

    return (
        <>
            <div className={onClose ? "sticky top-0 z-10 flex items-end gap-3 bg-white pb-2 pt-1" : "mb-2"}>
                <label className="label block min-w-0 flex-1">
                    Cerca per titolo
                    <input className="field mt-1.5 w-full font-normal" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
                </label>
                {onClose && <button type="button" className="act-quiet shrink-0" onClick={onClose}>Chiudi coda</button>}
            </div>
            <p className="mb-5 text-soft" role="status">
                {searching && (count === 0 ? "Nessun elemento trovato." : count === 1 ? "Un elemento trovato." : `${count} elementi trovati.`)}
            </p>
            <div className="space-y-8">
                {first.length > 0 && <QueueList entries={first} acted={acted} openKey={openKey} onOpen={onOpen} />}
                {rest.length > 0 && <QueueList title={heldTitle} entries={rest} acted={acted} openKey={openKey} onOpen={onOpen} />}
                {inStudio.length > 0 && <QueueList title="In Sanity, da pubblicare in Studio" entries={inStudio} acted={{}} openKey={openKey} onOpen={onOpen} />}
            </div>
            <LaterList key={searching ? "filtered" : "all"} sections={laterMatches} expand={searching} />
        </>
    );
}

/** The whole queue by family, for when one at a time is not enough. */
function QueueList({ title, entries, acted, openKey, onOpen }: {
    title?: string; entries: Entry[]; acted: Record<string, { decision: Decision; at: number }>; openKey: string; onOpen: (key: string) => void;
}) {
    const groups: [string, (e: Entry) => boolean][] = [
        ["Da pubblicare, clip e script", (e) => e.family === "Desk"],
        ["Sito", (e) => e.family === "Website"],
        ["Post social", (e) => e.family === "Social" && !slotPassed(e)],
        ["Approvati, in attesa di consegna", (e) => e.family === "Buffer"],
        ["Data passata, serve una data nuova", (e) => e.family === "Social" && slotPassed(e)],
    ];
    return (
        <div className="space-y-5">
            {title && <h3 className="border-t border-line pt-5 text-[1.25rem] font-bold tracking-[-0.015em]">{title}</h3>}
            {groups.map(([label, belongs]) => {
                const rows = entries.filter(belongs);
                if (rows.length === 0) return null;
                return (
                    <section key={label}>
                        <h4 className="font-semibold text-soft">{label}</h4>
                        <ul>
                            {rows.map((e) => (
                                <li key={e.key}>
                                    <button
                                        type="button"
                                        onClick={() => onOpen(e.key)}
                                        aria-current={e.key === openKey ? "true" : undefined}
                                        className="-mx-3 flex min-h-12 w-[calc(100%+1.5rem)] items-center justify-between gap-3 rounded-xl px-3 py-2 text-left hover:bg-stone aria-[current]:bg-stone"
                                    >
                                        <span className={`min-w-0 break-words font-semibold ${acted[e.key] ? "text-soft line-through" : ""}`}>{e.title}</span>
                                        <span className="flex-none text-soft">{acted[e.key] ? "deciso" : e.calendar?.date ? whenLabel(e.calendar.date) : ""}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </section>
                );
            })}
        </div>
    );
}

/** The rest of the house: what is being made, waiting or already scheduled. */
function LaterList({ sections, expand = false }: { sections: Later; expand?: boolean }) {
    const full = sections.filter((s) => s.rows.length > 0);
    if (full.length === 0) return null;
    return (
        <div className="mt-6 border-t border-line pt-3">
            {full.map((section) => (
                <details key={section.label} open={expand || undefined} className="border-b border-line last:border-b-0">
                    <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 font-semibold">
                        <span>{section.label}</span>
                        <span className="tabular text-soft">{section.rows.length}</span>
                    </summary>
                    <ul className="pb-3">
                        {section.rows.map((row) => (
                            <li key={row.key} className="flex items-baseline justify-between gap-4 py-1.5">
                                <a href={row.url} target="_blank" rel="noreferrer" className="min-w-0 break-words underline decoration-line hover:decoration-ink">{row.title}</a>
                                <span className="max-w-[40%] text-right text-soft">{row.state}</span>
                            </li>
                        ))}
                    </ul>
                </details>
            ))}
        </div>
    );
}
