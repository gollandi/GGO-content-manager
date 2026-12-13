"use client";

import { useEffect, useId, useRef, useState } from "react";
import MarkdownBlock from "../MarkdownBlock";
import AssetSheet, { proxyUrl } from "./AssetSheet";
import { PostStage, PostText, whatItIs } from "./PostPreview";
import { reachesPublic, where, noteTo } from "./GateSheets";
import { Icon } from "../Ui";
import AskAgents from "../social/AskAgents";
import { refOf } from "../../lib/social/agents";
import { composePosts, type Problem } from "../../lib/cancello/post-preview";
import { readableDetails } from "../../lib/cancello/need-details";
import { readHistory, eventWhen } from "../../lib/cancello/history";
import { dayLabel } from "../../lib/social/submission-state";
import { EDITORIAL_KINDS, needsNewDate } from "../../lib/house/families";
import type { Decision, Entry, WebsiteArticle } from "../../lib/cancello/gate-types";

type Act = { decision: Decision; at: number; problem?: string } | undefined;

/* ── The stage: the thing itself ────────────────────────────────────────── */

export function DocumentStage({ entry }: { entry: Entry }) {
    const [variant, setVariant] = useState(0);
    if (entry.calendar) {
        const posts = composePosts(entry.calendar);
        const post = posts[Math.min(variant, posts.length - 1)];
        return (
            <div className="flex min-h-0 flex-1 flex-col">
                {posts.length > 1 && (
                    <div className="flex flex-none flex-wrap gap-2 px-8 pt-5" role="group" aria-label="Versioni del post">
                        {posts.map((p, i) => (
                            <button key={i} type="button" aria-pressed={i === variant} onClick={() => setVariant(i)}
                                className={`min-h-11 rounded-xl px-4 font-semibold ${i === variant ? "bg-ink text-white" : "bg-white hover:bg-stone"}`}>
                                {p.channels.join(" e ") || `Versione ${i + 1}`}
                            </button>
                        ))}
                    </div>
                )}
                <div className="min-h-0 flex-1"><PostStage key={`${entry.key}-${variant}`} post={post} /></div>
            </div>
        );
    }
    return (
        <div className="min-h-0 flex-1 overflow-y-auto px-10 py-9 max-lg:overflow-visible max-sm:px-4 max-sm:py-5">
            <div className="mx-auto max-w-[52rem] bg-white px-10 py-9 max-sm:px-5 max-sm:py-6">
                {entry.desk && (
                    <>
                        {entry.desk.body && <MarkdownBlock content={entry.desk.body} className="max-w-[70ch] leading-relaxed" />}
                        <AssetSheet videos={entry.desk.videos} media={entry.desk.media} />
                    </>
                )}
                {entry.website && <WebsiteChange w={entry.website} />}
            </div>
        </div>
    );
}

function WebsiteChange({ w }: { w: WebsiteArticle }) {
    return (
        <>
            {w.patch && (
                <div className="space-y-8">
                    {w.patch.rationale && <MarkdownBlock content={w.patch.rationale} className="max-w-[70ch]" />}
                    {/* What the draft does, change by change: the text as it
                        stands beside the correction, read against each other. */}
                    {w.patch.operations.map((op, index) => (
                        <section key={index}>
                            <h3 className="mb-2 font-bold">
                                {op.type === "replace-text" ? "Sostituisce"
                                    : op.type === "insert-after" ? `Inserisce ${op.blocksCount === 1 ? "un blocco" : `${op.blocksCount} blocchi`} dopo`
                                    : op.type === "append" ? `Aggiunge ${op.blocksCount === 1 ? "un blocco" : `${op.blocksCount} blocchi`} in fondo`
                                    : op.type}
                            </h3>
                            <div className="grid grid-cols-2 gap-px bg-line max-md:grid-cols-1">
                                <div className="min-w-0 bg-stone p-4">
                                    <p className="font-semibold text-soft">{op.type === "replace-text" ? "Adesso" : "Dove"}</p>
                                    <p className={`mt-1 whitespace-pre-wrap break-words ${op.type === "replace-text" ? "text-soft line-through" : ""}`}>{op.anchorText ?? "Niente"}</p>
                                </div>
                                <div className="min-w-0 bg-mint-field p-4">
                                    <p className="font-semibold">Con la correzione</p>
                                    <p className="mt-1 whitespace-pre-wrap break-words">{op.newText ?? op.blocksText ?? "Niente"}</p>
                                </div>
                            </div>
                        </section>
                    ))}
                </div>
            )}
            {w.proposals.length > 0 && (
                <div className="mt-8 space-y-4">
                    <h3 className="font-bold">
                        {w.proposals.length === 1 ? "Proposta sulla pagina" : "Proposte sulla pagina"}
                        {!w.patch && ": approvando, Edmondo scrive la correzione"}
                    </h3>
                    {w.proposals.map((proposal, index) => (
                        <div key={`${proposal.need}-${index}`}>
                            <p className="font-semibold">{proposal.need}</p>
                            {proposal.actionStatus && <p className="text-soft">{proposal.actionStatus}</p>}
                            {readableDetails(proposal.details) && <MarkdownBlock content={readableDetails(proposal.details)} className="mt-1" />}
                        </div>
                    ))}
                </div>
            )}
        </>
    );
}

/* ── What comes next ────────────────────────────────────────────────────── */

/** A frame of a clip, over the title; asked for only where the strip is shown. */
function ClipFrame({ url }: { url: string }) {
    const [shown, setShown] = useState(false);
    useEffect(() => {
        const wide = window.matchMedia("(min-width: 64rem)");
        const read = () => setShown(wide.matches);
        read();
        wide.addEventListener("change", read);
        return () => wide.removeEventListener("change", read);
    }, []);
    return shown ? <video src={`${proxyUrl(url)}#t=1`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full object-cover" /> : null;
}

/** The queue under the stage: a yellow strip, one small sheet per decision. */
export function NextStrip({ entries, openKey, acted, decided, onOpen, onAll }: {
    entries: Entry[]; openKey: string; acted: Record<string, { decision: Decision; at: number }>; decided: boolean;
    onOpen: (key: string) => void; onAll: () => void;
}) {
    const at = entries.findIndex((e) => e.key === openKey);
    return (
        <nav aria-label="La coda" className="field-sun relative flex flex-none items-center gap-4 overflow-hidden px-8 py-4 max-lg:order-first max-lg:py-1.5 max-sm:px-5">
            <svg aria-hidden="true" className="pointer-events-none absolute -right-4 bottom-0 h-40 w-40 max-lg:hidden" viewBox="0 0 160 160">
                <path d="M160 0v160H0A160 160 0 0 1 160 0Z" fill="var(--tangerine)" />
            </svg>
            <p className="tabular flex-none text-[1.25rem] font-bold max-lg:flex-1">{at >= 0 ? `${at + 1} di ${entries.length}` : decided ? (entries.length === 0 ? "Finito" : entries.length === 1 ? "Ancora una" : `Ancora ${entries.length}`) : "Dalla coda"}</p>
            <ol className="relative flex min-w-0 flex-1 gap-2.5 overflow-x-auto p-1 max-lg:hidden">
                {entries.map((e) => {
                    const still = e.calendar?.media.find((m) => m.kind === "image") ?? e.desk?.media?.find((m) => m.kind === "image");
                    // A reel has no image of its own: a frame of it stands in.
                    const clip = still ? undefined : e.calendar?.media.find((m) => m.kind === "video") ?? e.desk?.media?.find((m) => m.kind === "video");
                    const done = acted[e.key];
                    const current = e.key === openKey;
                    return (
                        <li key={e.key} className="flex-none">
                            <button
                                type="button"
                                onClick={() => onOpen(e.key)}
                                aria-current={current ? "true" : undefined}
                                aria-label={`${e.title}${done ? ", deciso" : ""}`}
                                title={e.title}
                                className={`relative block h-[4.5rem] w-[3.625rem] overflow-hidden rounded-md bg-white text-left ${current ? "outline-3 outline-offset-2 outline-ink" : "hover:outline-2 hover:outline-offset-2 hover:outline-ink"}`}
                            >
                                {still
                                    // eslint-disable-next-line @next/next/no-img-element
                                    ? <img src={proxyUrl(still.url)} alt="" className="h-full w-full object-cover" />
                                    : <span className="block p-1.5 text-[14px] font-bold leading-[1.05] hyphens-auto" lang="it">{e.title}</span>}
                                {clip && <ClipFrame url={clip.url} />}
                                {done && <span className="absolute inset-0 flex items-center justify-center bg-leaf text-white"><Icon name="check" /></span>}
                            </button>
                        </li>
                    );
                })}
            </ol>
            <button type="button" onClick={onAll} className="act-outline relative flex-none whitespace-nowrap max-lg:min-h-11 max-lg:border-0 max-lg:bg-transparent max-lg:px-0 max-lg:underline">Tutta la coda</button>
        </nav>
    );
}

/* ── The side: facts, words, acts ───────────────────────────────────────── */

// Media only. Text problems (no-text, the YouTube title) stay advisory here, as
// they always have: they are shown on the post, and staging refuses the row loudly.
const MEDIA_REVIEW_BLOCKERS: ReadonlySet<Problem["code"]> = new Set([
    "reel-no-video", "carousel-count", "post-too-many", "post-no-image", "platform-no-media", "story-no-card", "story-one-frame",
    "assets-unavailable", "staged-unreadable",
]);

export function DocumentSide({ entry, isSocial, act, busy, problem, plannedDate, note, onNote, onDecide, onPublish, onNoteSheet, onOther, next, onOpen }: {
    entry: Entry; isSocial: boolean; act: Act; busy: boolean; problem: React.ReactNode; plannedDate: string;
    note: string; onNote: (value: string) => void;
    onDecide: (decision: Decision, opts?: { sanityId?: string; verdict?: "sent" | "not-sent" }) => void;
    onPublish: () => void; onNoteSheet: () => void; onOther: () => void;
    next: Entry | null; onOpen: (key: string) => void;
}) {
    const c = entry.calendar, d = entry.desk, w = entry.website;
    const posts = c ? composePosts(c) : [];
    const mediaNeedsReview = isSocial && posts.some((post) => post.problems.some(({ code }) => MEDIA_REVIEW_BLOCKERS.has(code)));
    const readyHintId = useId();
    const mark = entry.mark ?? null;
    const { events, rest } = readHistory(c?.notes ?? (d ? d.correction : ""));
    // The day only: an approval sends a day, so a time here would promise an hour nobody keeps.
    const day = dayLabel(plannedDate || c?.date);
    const passed = c ? needsNewDate({ proposed: c.date ?? null, planned: plannedDate }) : false;
    const elsewhere = [...new Set(posts.flatMap((p) => p.elsewhere))];

    const noteBox = useRef<HTMLTextAreaElement>(null);
    // These two carry the note: without one, take the person to the box.
    const withNote = (decision: "comment" | "request") => {
        if (!note.trim()) { noteBox.current?.focus(); noteBox.current?.scrollIntoView?.({ block: "center" }); }
        onDecide(decision);
    };

    const facts: [string, React.ReactNode][] = c
        ? [
            ["Dove", <>{where(entry)}{elsewhere.length > 0 && <span className="block font-normal text-soft">{elsewhere.join(", ")}: non si pubblica da qui</span>}</>],
            ["Quando", day ? <>{day}{passed && <span className="block text-alarm">{isSocial ? "La data è passata: ne sceglie una JJ" : "La data è passata"}</span>}</> : "Data da decidere"],
            ["Cosa", [...new Set(posts.map((p) => whatItIs(p)))].join("; ")],
            ...(entry.family === "Buffer" ? [["Stato", "Approvato, in attesa di consegna"] as [string, string]] : []),
            ...(!isSocial && c.orderedBy === "JJ" ? [["Nasce da", "Un tuo ordine"] as [string, string]] : []),
        ]
        : d
            ? [
                ["Cosa", EDITORIAL_KINDS.find((k) => k.type === d.type)?.label ?? d.type],
                ...(d.due ? [["Entro", dayLabel(d.due) ?? d.due] as [string, string]] : []),
                ...(d.priority === "Urgent" || d.priority === "High" ? [["Priorità", d.priority === "Urgent" ? "Urgente" : "Alta"] as [string, string]] : []),
            ]
            : w
                ? [
                    ["Cosa", w.patch ? `Correzione alla pagina, ${w.patch.operations.length === 1 ? "una modifica" : `${w.patch.operations.length} modifiche`}` : "Proposta sulla pagina"],
                    ...(w.liveUrl ? [["Pagina", <a key="u" href={w.liveUrl} target="_blank" rel="noreferrer" className="break-all underline">{w.liveUrl.replace(/^https?:\/\//, "")}</a>] as [string, React.ReactNode]] : []),
                ]
                : [];

    return (
        <section className="flex min-h-[100dvh] flex-col bg-white max-lg:min-h-0" aria-label="Dettagli e decisione">
            <div className="flex-1 space-y-6 px-9 pb-8 pt-8 max-lg:px-6 max-sm:px-5">
                <h2 className="document-title text-[2rem] max-sm:text-[1.75rem]">{entry.title}</h2>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
                    {facts.map(([k, v]) => (
                        <div key={k} className="contents">
                            <dt className="text-soft">{k}</dt>
                            <dd className="min-w-0 font-semibold">{v}</dd>
                        </div>
                    ))}
                </dl>

                {mark && (
                    <p className={`flex gap-2.5 rounded-xl px-4 py-3 ${mark.kind === "ready" ? "bg-mint-field" : "field-rose"}`}>
                        <Icon name={mark.kind === "ready" ? "check" : "pencil"} className={mark.kind === "ready" ? "mt-0.5 text-leaf" : "mt-0.5"} />
                        <span>
                            <strong>{mark.kind === "ready" ? `Controllato da ${mark.by}` : `${mark.by} ha chiesto modifiche`}</strong>
                            {(() => { const said = [...events].reverse().find((e) => e.by === mark.by)?.text; return said ? <span className="block">{said}</span> : null; })()}
                            {isSocial && mark.kind === "changes" && <span className="block">JJ deve rimandare il post per la correzione.</span>}
                        </span>
                    </p>
                )}

                {posts.map((post, i) => (
                    <div key={i}>
                        {posts.length > 1 && <h3 className="mb-1 font-bold">{post.channels.join(" e ") || `Versione ${i + 1}`}</h3>}
                        <PostText post={post} />
                    </div>
                ))}
                {c && !isSocial && !c.hasAssets && c.canva && <p className="notice">C&apos;è solo un vecchio link Canva: nessun file si vede da qui.</p>}

                {(events.length > 0 || (rest && !isSocial)) && (
                    <section>
                        <h3 className="mb-3 text-[1.25rem] font-bold tracking-[-0.015em]">Che cosa è successo</h3>
                        {events.length > 0 && (
                            <ol className="space-y-3.5">
                                {events.map((e, i) => (
                                    <li key={i}>
                                        <p><strong>{e.by}</strong> {e.what}</p>
                                        {e.text && <p>{e.text}</p>}
                                        <p className="text-soft"><time dateTime={e.at}>{eventWhen(e.at)}</time></p>
                                    </li>
                                ))}
                            </ol>
                        )}
                        {rest && !isSocial && (d
                            ? <p className="mt-2 whitespace-pre-wrap">{rest}</p>
                            : (
                                <details className="mt-3">
                                    <summary className="flex min-h-11 cursor-pointer items-center text-soft">Note della casa</summary>
                                    <pre className="whitespace-pre-wrap break-words font-sans text-[15px]">{rest}</pre>
                                </details>
                            ))}
                    </section>
                )}

                {isSocial && c && (
                    <AskAgents key={c.rowId} post={{ title: entry.title, line: [c.platforms, dayLabel(c.date)].filter(Boolean).join(", "), ref: refOf(c) }} />
                )}

                {isSocial && !act && (
                    <label className="label">
                        La tua nota
                        <textarea
                            ref={noteBox}
                            rows={3}
                            value={note}
                            onChange={(e) => onNote(e.target.value)}
                            placeholder="Cosa va cambiato, o cosa hai controllato"
                            className="field mt-1.5 font-normal"
                        />
                        <span className="hint mt-1.5 block font-normal">
                            La nota serve per chiedere modifiche, è facoltativa per «Pronto per JJ». Da qui non esce niente: pubblica solo JJ.
                        </span>
                    </label>
                )}
            </div>

            {/* The acts: always in view, the same place on every post. */}
            <div className="sticky bottom-0 z-30 space-y-2.5 border-t border-line bg-white px-9 py-5 max-lg:bottom-[calc(4.6rem+env(safe-area-inset-bottom))] max-lg:px-6 max-lg:py-3 max-sm:px-5">
                {problem}
                {!isSocial && !act && c?.heldUnreadable && (
                    <p className="notice" role="alert">Non riesco a leggere da Sanity lo stato della consegna: un post potrebbe essere già su Buffer o RobinReach.</p>
                )}
                {!isSocial && !act && c?.held?.map((post) => (
                    <div key={post.sanityId} className="notice" role="alert">
                        <p>{post.message}</p>
                        {post.reason && <p className="mt-1 font-normal">Risposta ricevuta: {post.reason}</p>}
                        <div className="mt-2.5 grid grid-cols-2 gap-2">
                            {([["sent", "Consegna trovata"], ["not-sent", "Nessuna consegna"]] as const).map(([verdict, label]) => (
                                <button key={verdict} type="button" disabled={busy} className="act-quiet"
                                    onClick={() => onDecide("settle", { sanityId: post.sanityId, verdict })}
                                    aria-label={`${post.platform}: ${label}`}>
                                    {label}
                                </button>
                            ))}
                        </div>
                    </div>
                ))}
                {w?.patchState === "awaiting-publish" ? (
                    <>
                        <p className="font-semibold">La bozza è già in Sanity. Rileggila in Studio prima di pubblicarla.</p>
                        {w.draftId?.startsWith("drafts.") && w.draftType ? (
                            <a href={`https://ggomed.co.uk/studio/intent/edit/id=${encodeURIComponent(w.draftId.slice("drafts.".length))};type=${encodeURIComponent(w.draftType)}`}
                                target="_blank" rel="noreferrer" className="act-primary w-full">Apri la bozza in Studio</a>
                        ) : (
                            <>
                                {w.draftId && <p className="hint break-all">ID bozza: {w.draftId}</p>}
                                <a href="https://ggomed.co.uk/studio" target="_blank" rel="noreferrer" className="act-outline w-full">Apri Sanity Studio</a>
                            </>
                        )}
                    </>
                ) : act ? (
                    <Landed entry={entry} act={act} next={next} onOpen={onOpen} />
                ) : isSocial ? (
                    <>
                        {mediaNeedsReview && (
                            <p id={readyHintId} className="text-soft">
                                Per segnare il post come pronto, serve un&apos;anteprima completa. Segnala il problema con «Chiedi modifiche» oppure aggiorna la coda se i file sono stati aggiunti.
                            </p>
                        )}
                        <button type="button" disabled={busy || mediaNeedsReview} onClick={() => onDecide("ready")} className="act-primary w-full" aria-describedby={mediaNeedsReview ? readyHintId : undefined}>
                            Pronto per JJ
                        </button>
                        <div className="grid grid-cols-2 gap-2">
                            <button type="button" disabled={busy} onClick={() => withNote("comment")} className="act-outline px-3">Aggiungi nota</button>
                            <button type="button" disabled={busy} onClick={() => withNote("request")} className="act-outline px-3">Chiedi modifiche</button>
                        </div>
                    </>
                ) : (
                    <>
                        <button type="button" disabled={busy} onClick={onPublish} className={`w-full ${reachesPublic(entry) ? "act-publish" : "act-primary"}`}>
                            {entry.family === "Buffer" ? "Invia…"
                                : entry.target === "website" ? (w?.patch ? "Applica come bozza…" : "Commissiona a Edmondo…")
                                : c ? "Approva e pubblica…" : "Approva…"}
                        </button>
                        <div className="grid grid-cols-[1fr_auto] gap-2">
                            <button type="button" disabled={busy} onClick={onNoteSheet} className="act-outline">
                                <Icon name="back" size={20} /> Rimanda con una nota
                            </button>
                            {entry.target !== "website" ? (
                                <button type="button" disabled={busy} onClick={onOther} className="act-outline w-14 px-0" aria-label="Altro: rifiuta, già fatto, elimina">
                                    <Icon name="more" />
                                </button>
                            ) : (
                                <a href={entry.notionUrl} target="_blank" rel="noreferrer" className="act-quiet">Notion</a>
                            )}
                        </div>
                    </>
                )}
            </div>
        </section>
    );
}

function Landed({ entry, act, next, onOpen }: { entry: Entry; act: NonNullable<Act>; next: Entry | null; onOpen: (key: string) => void }) {
    const at = new Date(act.at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
    const what = act.decision === "approve" ? "Approvato"
        : act.decision === "send" ? "Consegnato a Buffer"
        : act.decision === "modify" ? `Rimandato a ${noteTo(entry)}`
        : act.decision === "done" ? "Chiuso, già fatto"
        : act.decision === "delete" ? "Eliminato"
        : "Rifiutato";
    return (
        <div className="space-y-2.5" role="status">
            {act.problem && <p className="notice">{act.problem}</p>}
            <p className="flex items-center gap-2.5 font-semibold"><Icon name="check" className="text-leaf" /> {what} alle {at}</p>
            {next && (
                <button type="button" className="act-primary w-full" onClick={() => onOpen(next.key)}>
                    <span className="min-w-0 truncate">Il prossimo: {next.title}</span> <Icon name="arrow" size={20} />
                </button>
            )}
        </div>
    );
}
