"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useSession } from "next-auth/react";
import type { Entry } from "../../lib/cancello/gate-types";
import { readHistory } from "../../lib/cancello/history";
import { dayLabel, submissionState, waitingForCorrection, type SubmissionView } from "../../lib/social/submission-state";
import { slotIsPast } from "../../lib/social/calendar-days";
import { Icon } from "../Ui";
import { proxyUrl } from "./AssetSheet";

/**
 * The social media manager's day, in the order it matters: what JJ sent
 * back, what to check before JJ, where their own posts stand, the comments,
 * and the way to bring a new post.
 */

const STEPS = ["In preparazione sul server", "Controllo della casa", "Aspetta JJ", "Pubblicato"];
const STEP_OF: Record<string, number> = {
    "In preparazione sul server": 1, "Controllo della casa": 2, "In lavorazione nella casa": 2, "Aspetta JJ": 3,
    "Approvato da JJ": 3, Programmato: 3, Pubblicato: 4,
};

function Thumb({ src }: { src: string | null }) {
    return src
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={src} alt="" loading="lazy" className="h-[3.75rem] w-12 flex-none rounded-md bg-neutral object-cover" />
        : <span aria-hidden="true" className="h-[3.75rem] w-12 flex-none rounded-md bg-white/60" />;
}

const subThumb = (s: SubmissionView) => {
    const f = s.files.find((x) => x.kind === "image");
    return f ? `/api/social/submissions/file?id=${s.id}&name=${f.name}` : null;
};

const sentBackNote = (s: SubmissionView) => [...readHistory(s.notes).events].reverse().find((e) => e.sentBack)?.text ?? "";

export default function SocialToday({ heading, problem, freshness, reload, loading, failed, refreshes, entries, later, onOpen }: {
    heading: string; problem: ReactNode; freshness: ReactNode; reload: ReactNode; loading: boolean; failed: boolean;
    /** Counts presses of "Aggiorna": these reads follow it too. */
    refreshes: number;
    entries: Entry[];
    later: { label: string; rows: { key: string; title: string; state: string; url: string }[] }[];
    onOpen: (key: string) => void;
}) {
    const { data: session } = useSession();
    const [subs, setSubs] = useState<SubmissionView[] | "unreadable" | null>(null);
    const [drafts, setDrafts] = useState<number | null>(null);

    useEffect(() => {
        let gone = false;
        fetch("/api/social/submissions", { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
            .then((j) => { if (!gone) setSubs(Array.isArray(j.submissions) ? j.submissions : "unreadable"); })
            .catch(() => { if (!gone) setSubs("unreadable"); });
        fetch("/api/social/comments", { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => {
                if (gone || !Array.isArray(j?.rows)) return;
                setDrafts(j.rows.filter((r: { status: string | null; latestDraft: unknown; ready?: unknown[] }) =>
                    r.status === "Pending" && r.latestDraft && !(r.ready?.length)).length);
            })
            .catch(() => undefined);
        return () => { gone = true; };
    }, [refreshes]);

    const mine = Array.isArray(subs) ? subs : [];
    const back = waitingForCorrection(mine);
    const toCheck = entries.filter((e) => !e.mark);
    const checked = entries.filter((e) => e.mark);
    const name = session?.user?.name?.split(" ")[0] ?? "";
    const line = back.length === 1 ? "JJ aspetta una tua correzione."
        : back.length > 1 ? `JJ aspetta ${back.length} tue correzioni.`
        : toCheck.length === 1 ? "C'è un post da controllare."
        : toCheck.length > 1 ? `Ci sono ${toCheck.length} post da controllare.`
        : loading || failed || !Array.isArray(subs) ? "" : "Niente ti aspetta.";

    const row = (e: Entry, extra?: string) => (
        <li key={e.key} className="border-t border-line">
            <button type="button" onClick={() => onOpen(e.key)} className="group flex min-h-16 w-full items-center gap-4 py-2.5 text-left">
                <Thumb src={(() => { const m = e.calendar?.media.find((x) => x.kind === "image"); return m ? proxyUrl(m.url) : null; })()} />
                <span className="min-w-0 flex-1">
                    <span className="block font-semibold group-hover:underline">{e.title}</span>
                    <span className="block text-soft">
                        {extra ?? (e.calendar && slotIsPast(e.calendar.date) ? "La data è passata, ne sceglie una JJ"
                            : [e.calendar?.platforms, dayLabel(e.calendar?.date) ?? "data da decidere"].filter(Boolean).join(", "))}
                    </span>
                </span>
                <Icon name="arrow" size={20} />
            </button>
        </li>
    );

    const laterRows = later.filter((s) => s.rows.length > 0);

    return (
        <div className="flex min-h-[100dvh] flex-col">
            <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-10 pb-8 pt-9 max-sm:px-5 max-sm:pb-6 max-sm:pt-6">
                <div>
                    <h1 className="document-title text-[2.75rem] max-sm:text-[2rem]">{name ? `Ciao ${name}. ` : ""}{line}</h1>
                    <p className="sr-only">{heading}</p>
                </div>
                <div className="flex items-center gap-4">{freshness}{reload}</div>
                {problem && <div className="w-full">{problem}</div>}
            </header>

            <div className="grid flex-1 grid-cols-[1.35fr_1fr] auto-rows-auto max-lg:grid-cols-1">
                {back.length > 0 && (
                    <section className="field-sun px-10 py-9 max-sm:px-5 max-sm:py-7" aria-labelledby="oggi-rimandati">
                        <h2 id="oggi-rimandati" className="document-title mb-3 text-[2rem] max-sm:text-[1.75rem]">
                            {back.length === 1 ? "JJ ti ha rimandato un post" : `JJ ti ha rimandato ${back.length} post`}
                        </h2>
                        <ul className="space-y-6">
                            {back.map((s) => (
                                <li key={s.id}>
                                    <div className="flex items-start gap-4">
                                        <Thumb src={subThumb(s)} />
                                        <div className="min-w-0">
                                            <p className="font-semibold">{s.title}</p>
                                            {sentBackNote(s) && <p className="max-w-[52ch]">“{sentBackNote(s)}”</p>}
                                        </div>
                                    </div>
                                    <Link href={`/posts?correggi=${encodeURIComponent(s.id)}`} className="act-primary mt-4">Correggi e riproponi</Link>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}

                <section className={`field-rose px-10 py-9 max-sm:px-5 max-sm:py-7 ${back.length === 0 ? "col-span-full" : ""}`} aria-labelledby="oggi-controlla">
                    <h2 id="oggi-controlla" className="document-title mb-2 text-[2rem] max-sm:text-[1.75rem]">Controlla prima di JJ</h2>
                    {loading ? <p>{failed ? "Ancora niente da mostrare. La pagina riprova da sola; se continua a non andare, avvisa JJ." : "Carico la coda…"}</p>
                        : toCheck.length === 0 ? <p>Li hai visti tutti.</p>
                        : <ul className="mt-3">{toCheck.map((e) => row(e))}</ul>}
                    {checked.length > 0 && (
                        <details className="mt-4">
                            <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Già visti, aspettano JJ ({checked.length})</summary>
                            <ul>{checked.map((e) => row(e, e.mark?.kind === "ready" ? `Controllato da ${e.mark.by}` : `Modifiche chieste da ${e.mark?.by}`))}</ul>
                        </details>
                    )}
                </section>

                <section className="field-stone row-span-2 px-10 py-9 max-sm:px-5 max-sm:py-7" aria-labelledby="oggi-tuoi">
                    <h2 id="oggi-tuoi" className="document-title mb-3 text-[2rem] max-sm:text-[1.75rem]">I tuoi post</h2>
                    {subs === null ? <p className="text-soft">Apro…</p>
                        : subs === "unreadable" ? <p>Non riesco a leggere i tuoi post adesso.</p>
                        : mine.length === 0 ? <p>Ancora nessuno.</p>
                        : (
                            <ul>
                                {mine.slice(0, 5).map((s) => {
                                    const state = submissionState(s);
                                    const step = STEP_OF[state];
                                    return (
                                        <li key={s.id} className="flex items-center gap-4 border-t border-line py-3">
                                            <Thumb src={subThumb(s)} />
                                            <div className="min-w-0 flex-1">
                                                <p className="font-semibold">{s.title}</p>
                                                <p className="text-soft">{state}{s.date ? `, per ${dayLabel(s.date)}` : ""}</p>
                                                {step && (
                                                    <p className="mt-1.5 flex gap-1.5" aria-hidden="true">
                                                        {STEPS.map((label, i) => <span key={label} className={`h-2 w-7 rounded-full ${i < step ? "bg-ink" : "bg-ink/15"}`} />)}
                                                    </p>
                                                )}
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    <Link href="/posts#miei" className="act-text -ml-2 mt-2">Tutti i tuoi post</Link>
                </section>

                <section className="field-mint px-10 py-8 max-sm:px-5" aria-labelledby="oggi-commenti">
                    <h2 id="oggi-commenti" className="document-title text-[1.75rem]">
                        <Link href="/comments" className="hover:underline">Commenti</Link>
                    </h2>
                    <p className="mt-1">{drafts === null ? "Le risposte che Samantha prepara per YouTube" : drafts === 0 ? "Nessuna bozza da leggere" : drafts === 1 ? "Una bozza di Samantha da leggere" : `${drafts} bozze di Samantha da leggere`}</p>
                </section>
                <section className="field-leaf flex flex-col items-start px-10 py-9 max-sm:px-5 max-sm:py-7" aria-labelledby="oggi-proponi">
                    <h2 id="oggi-proponi" className="document-title text-[2rem] max-sm:text-[1.75rem]">Hai un post pronto?</h2>
                    <p className="mb-5 mt-1">Portalo qui: file, testo, data.</p>
                    <Link href="/posts" className="act-outline border-white"><Icon name="plus" /> Proponi un post</Link>
                </section>
            </div>

            {laterRows.length > 0 && (
                <section className="px-10 py-9 max-sm:px-5" aria-label="Il resto del calendario">
                    {laterRows.map((s) => (
                        <details key={s.label} className="max-w-3xl border-b border-line last:border-b-0">
                            <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 font-semibold">
                                <span>{s.label}</span><span className="tabular text-soft">{s.rows.length}</span>
                            </summary>
                            <ul className="pb-3">
                                {s.rows.map((r) => (
                                    <li key={r.key} className="flex items-baseline justify-between gap-4 py-1.5"><span className="min-w-0 break-words">{r.title}</span><span className="max-w-[40%] text-right text-soft">{r.state}</span></li>
                                ))}
                            </ul>
                        </details>
                    ))}
                </section>
            )}
        </div>
    );
}
