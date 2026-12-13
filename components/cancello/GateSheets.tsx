"use client";

import { LINKEDIN_DESTINATIONS, isLinkedInDestination, type LinkedInDestination } from "../../lib/cancello/linkedin-destination";

import { useState } from "react";
import { META_DESTINATIONS, type MetaDestination } from "../../lib/cancello/meta-destinations";
import { composePosts, type PostPreview } from "../../lib/cancello/post-preview";
import type { Decision, Entry } from "../../lib/cancello/gate-types";
import { readHistory } from "../../lib/cancello/history";
import { dayLabel } from "../../lib/social/submission-state";
import { Sheet, useArmed } from "../Ui";
import { proxyUrl } from "./AssetSheet";
import { whatItIs } from "./PostPreview";

/** Whether approving this reaches the public, and so wears the publishing colour. */
export function reachesPublic(entry: Entry): boolean {
    return entry.target === "calendar" || entry.desk?.type === "publish-approval";
}

const join = (list: string[]) => list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} e ${list[list.length - 1]}`;

/** Where a calendar row goes, across its variants. */
export function channelsOf(entry: Entry): string[] {
    return entry.calendar ? [...new Set(composePosts(entry.calendar).flatMap((p) => p.channels))] : [];
}
export const where = (entry: Entry): string => join(channelsOf(entry)) || "canale non indicato";

/** Who proposed this post with their own tools, if a person did: the correction is theirs. */
export function authorOf(entry: Entry): string | null {
    const notes = entry.calendar?.notes ?? "";
    if (!/^\[submission:[^\]]+\]/m.test(notes)) return null;
    return readHistory(notes).events.find((e) => e.text.startsWith("Post finito proposto dal Cockpit."))?.by ?? null;
}

/** Who a sent-back row goes to. */
export const noteTo = (entry: Entry): string => (entry.target === "website" ? "Edmondo" : authorOf(entry) ?? "Ernesto");

function Failure({ error }: { error: string | null }) {
    return error ? <p className="notice mb-4" role="alert">{error}</p> : null;
}

/**
 * The second step of every approval. What goes out, where and when; the date
 * JJ can still change; then the act, armed a moment after the sheet opens.
 */
export function PublishSheet({ entry, busy, error, plannedDate, needsDate, minDate, onDate, note, onNote, onClose, onConfirm, linkedinDestination, onLinkedInDestination }: {
    entry: Entry; busy: boolean; error: string | null; plannedDate: string; needsDate: boolean; minDate: string;
    onDate: (value: string) => void; note: string; onNote: (value: string) => void;
    onClose: () => void; onConfirm: (metaDestinations?: MetaDestination[]) => void;
    linkedinDestination: LinkedInDestination | "";
    onLinkedInDestination: (destination: LinkedInDestination | "") => void;
}) {
    const armed = useArmed();
    const publishes = reachesPublic(entry);
    const c = entry.calendar;
    const posts = c ? composePosts(c) : [];
    const [selection, setSelection] = useState<MetaDestination[]>([...META_DESTINATIONS]);
    const [failedEndings, setFailedEndings] = useState<Partial<Record<MetaDestination, string>>>({});
    const meta = META_DESTINATIONS.map((channel) => ({ channel, post: posts.find((p) => p.channels.includes(channel)) }));
    const both = meta.every(({ post }) => post !== undefined);
    const buffer = entry.family === "Buffer";
    const canChoose = both && c?.status === "Review" && !buffer;
    const active = canChoose ? selection : [...META_DESTINATIONS];
    const destinations = channelsOf(entry).filter((channel) =>
        !canChoose || !META_DESTINATIONS.some((m) => m === channel) || selection.some((m) => m === channel));
    const activePosts = canChoose && c ? composePosts({ ...c, platforms: destinations.join(", ") }) : posts;
    const stop = canChoose && (selection.length === 0
        || meta.some(({ channel, post }) => active.includes(channel) && failedEndings[channel] !== undefined && failedEndings[channel] === post?.images.at(-1)?.url)
        || activePosts.some(({ problems }) =>
        problems.some(({ code }) => [
            "no-text", "no-kind", "no-channel", "channel-refuses", "reel-no-video", "platform-no-media",
            "carousel-count", "post-too-many", "post-no-image", "assets-unavailable", "staged-unreadable",
            "youtube-no-title", "youtube-title-too-long",
        ].includes(code))));
    const stills = posts.flatMap((p) => p.images).filter((m, i, all) => all.findIndex((x) => x.url === m.url) === i).slice(0, 10);
    const problems = activePosts.some((p) => p.problems.length > 0);
    const hasLinkedIn = /\blinkedin\b/i.test(c?.platforms ?? "") || /-linkedin-post\b/i.test(c?.sanitySync ?? "");
    const day = dayLabel(plannedDate);
    const title = !publishes
        ? entry.target === "website" ? "Applica come bozza" : "Approva"
        : !c ? "Può uscire al pubblico"
            : buffer ? (day && plannedDate > minDate ? `Esce al pubblico ${day}` : "Esce al pubblico subito")
            : needsDate ? "La data è passata: scegline una nuova"
                : plannedDate === minDate ? "Esce al pubblico oggi, appena è pronto"
                : day ? `Esce al pubblico ${day}`
                    : "Esce al pubblico appena è pronto";
    const lead = c
        ? `Su ${join(destinations) || "nessun canale selezionato"}: ${[...new Set(activePosts.map((p) => whatItIs(p).toLowerCase()))].join(", ")}.${buffer ? " Vale la data dei post già preparati: se manca o è passata, escono subito." : ""}`
        : entry.target === "website"
            ? "La correzione diventa una bozza in Sanity. Non pubblica: si pubblica in Studio."
            : publishes ? "Con il tuo sì la casa può portarla fuori. Una bozza del sito resta da pubblicare in Studio." : "La casa prosegue il lavoro. Da qui non esce niente.";
    return (
        <Sheet title={title} tone={publishes ? "publish" : "plain"} lead={<p className="max-w-[46ch]">{lead}</p>} onClose={onClose}>
            <Failure error={error} />
            <p className="font-semibold">{entry.title}</p>
            {both && (
                <fieldset className="mt-4 min-w-0" disabled={busy}>
                    <legend className="font-bold">{canChoose ? "Destinazioni e ultima slide" : "Versioni per canale"}</legend>
                    <div className="grid grid-cols-2 gap-2">
                        {meta.map(({ channel, post }) => (
                            <div key={channel} className="min-w-0 rounded-lg border border-line p-2">
                                {canChoose ? (
                                    <label className="flex min-h-11 cursor-pointer items-center gap-2 font-bold">
                                        <input type="checkbox" checked={active.includes(channel)} onChange={(event) => {
                                            const checked = event.target.checked;
                                            setSelection((current) => META_DESTINATIONS.filter((m) => m === channel ? checked : current.includes(m)));
                                        }} />
                                        {channel}
                                    </label>
                                ) : <h3 className="font-bold">{channel}</h3>}
                                <ChannelEnding channel={channel} post={post!} failed={failedEndings[channel]}
                                    onError={(url) => setFailedEndings((current) => ({ ...current, [channel]: url }))} />
                                {canChoose && !active.includes(channel) && <p className="hint mt-1">Non verrà pubblicato</p>}
                            </div>
                        ))}
                    </div>
                    {c?.contentType === "Carousel" && meta[0].post!.images.at(-1) && meta[1].post!.images.at(-1) && (
                        <p className="hint mt-2">{meta[0].post!.images.at(-1)?.url === meta[1].post!.images.at(-1)?.url
                            ? "Stesso file finale su entrambi i canali."
                            : "File finali diversi: confronta le due anteprime."}</p>
                    )}
                    {canChoose && selection.length === 0 && <p className="notice mt-2">Spunta almeno una destinazione Meta.</p>}
                </fieldset>
            )}
            {!both && stills.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2" aria-label="Le immagini, in ordine">
                    {stills.map((m, i) => (
                        <li key={m.url}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={proxyUrl(m.url)} alt={`Immagine ${i + 1}`} className="h-[4.75rem] w-[3.75rem] rounded-md bg-neutral object-cover" />
                        </li>
                    ))}
                </ul>
            )}
            {problems && <p className="notice mt-4">Così com&apos;è qualcosa la ferma: leggi l&apos;avviso sul post prima di pubblicare.</p>}
            {c && !buffer && (
                <label className="label mt-5">
                    Data di uscita
                    <input type="date" min={minDate} value={plannedDate} onChange={(e) => onDate(e.target.value)} className="field mt-1.5" />
                    {c.date && plannedDate && plannedDate !== c.date.slice(0, 10) && (
                        <span className="hint mt-1 block font-normal">Era proposta per {dayLabel(c.date)}.</span>
                    )}
                </label>
            )}
            {hasLinkedIn && (
                <label className="label mt-4">
                    Profilo LinkedIn
                    <select className="field mt-1.5" value={linkedinDestination} onChange={(event) => {
                        const value = event.target.value;
                        onLinkedInDestination(isLinkedInDestination(value) ? value : "");
                    }}>
                        <option value="">Scegli il profilo</option>
                        {LINKEDIN_DESTINATIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                    </select>
                </label>
            )}
            {!buffer && (
                <label className="label mt-4">
                    Nota a {entry.target === "website" ? "Edmondo" : "Ernesto"} <span className="hint font-normal">(facoltativa)</span>
                    <input value={note} onChange={(e) => onNote(e.target.value)} className="field mt-1.5" />
                </label>
            )}
            <div className="mt-6 grid gap-2">
                <button type="button" className={publishes ? "act-publish min-h-14" : "act-primary min-h-14"} disabled={!armed || busy || (!buffer && needsDate) || (hasLinkedIn && !linkedinDestination) || stop} onClick={() => onConfirm(canChoose ? selection : undefined)}>
                    {busy ? "Un momento…" : !publishes ? (entry.target === "website" ? "Sì, applica come bozza" : "Sì, approva") : buffer ? "Sì, invia" : c ? "Sì, pubblica" : "Sì, approva"}
                </button>
                <button type="button" className="act-text" onClick={onClose}>Torna al post</button>
            </div>
        </Sheet>
    );
}

/** Send it back: one note, one act. */
/** Show the actual last image in its original proportions, not a square crop. */
function ChannelEnding({ channel, post, failed, onError }: {
    channel: MetaDestination; post: PostPreview; failed?: string; onError: (url: string) => void;
}) {
    const last = post.images.at(-1);
    if (post.video) return <video controls preload="metadata" playsInline src={proxyUrl(post.video.url)} aria-label={channel + ": anteprima video"} className="mt-1 w-full rounded-md" />;
    if (!last || failed === last.url) return <p className="notice mt-1">{post.format === "carousel" ? "Ultima slide non visibile" : "Immagine non visibile"}</p>;
    const label = post.format === "carousel" ? `Ultima slide (${post.images.length} di ${post.images.length})` : "Immagine del post";
    return (
        <figure className="mt-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={proxyUrl(last.url)} alt={`${channel}: ${label}`} onError={() => onError(last.url)} className="max-h-64 w-full rounded-md bg-neutral object-contain" />
            <figcaption className="hint mt-1">{label}</figcaption>
        </figure>
    );
}

export function NoteSheet({ entry, busy, error, note, standing, onNote, onClose, onSend }: {
    entry: Entry; busy: boolean; error: string | null; note: string;
    /** The instruction already on the row, offered for editing: sending it unchanged says nothing new. */
    standing: string;
    onNote: (value: string) => void; onClose: () => void; onSend: (value: string) => void;
}) {
    return (
        <Sheet title="Che cosa va cambiato?" lead={<p className="text-soft">{entry.title}</p>} onClose={onClose}>
            <Failure error={error} />
            <label className="label">
                {authorOf(entry) ? `La nota va a ${authorOf(entry)}, che corregge il post` : `La nota va a ${noteTo(entry)} e resta sulla proposta`}
                <textarea rows={6} value={note} onChange={(e) => onNote(e.target.value)} className="field mt-1.5" />
            </label>
            <div className="mt-5 grid gap-2">
                <button type="button" className="act-primary min-h-14" disabled={busy || !note.trim() || note.trim() === standing.trim()} onClick={() => onSend(note)}>
                    {busy ? "Un momento…" : "Rimanda con la nota"}
                </button>
                <button type="button" className="act-text" onClick={onClose}>Annulla</button>
            </div>
        </Sheet>
    );
}

const CLOSINGS: { decision: Decision; label: string; what: string; ask: string; yes: string }[] = [
    { decision: "reject", label: "Rifiuta", what: "Non si fa. La proposta si ferma qui.", ask: "Rifiutare questa proposta?", yes: "Sì, rifiuta" },
    { decision: "done", label: "Già fatto", what: "Il lavoro è già uscito altrove. Chiude la riga e non torna a chiedere.", ask: "Segnare come già fatto?", yes: "Sì, è già fatto" },
    { decision: "delete", label: "Elimina", what: "Archivia la pagina in Notion e la toglie dal Cancello.", ask: "Eliminare questa proposta?", yes: "Sì, elimina" },
];

/** The closings used now and then. Each is chosen, then confirmed. */
export function OtherSheet({ entry, busy, error, note, onNote, onClose, onDecide }: {
    entry: Entry; busy: boolean; error: string | null; note: string;
    onNote: (value: string) => void; onClose: () => void; onDecide: (decision: Decision) => void;
}) {
    const [chosen, setChosen] = useState<Decision | null>(null);
    const c = CLOSINGS.find((x) => x.decision === chosen);
    return (
        <Sheet title={c ? c.ask : "Altro"} lead={<p className="text-soft">{entry.title}</p>} onClose={onClose}>
            <Failure error={error} />
            {c ? (
                <ConfirmClosing key={c.decision} what={c.what} yes={c.yes} busy={busy} note={note} onNote={onNote}
                    onYes={() => onDecide(c.decision)} onBack={() => setChosen(null)} />
            ) : (
                <div>
                    {CLOSINGS.map((x) => (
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
                    <a href={entry.notionUrl} target="_blank" rel="noreferrer" className="act-quiet mt-6 w-full">Apri in Notion</a>
                </div>
            )}
        </Sheet>
    );
}

function ConfirmClosing({ what, yes, busy, note, onNote, onYes, onBack }: {
    what: string; yes: string; busy: boolean; note: string; onNote: (v: string) => void; onYes: () => void; onBack: () => void;
}) {
    const armed = useArmed();
    return (
        <>
            <p>{what}</p>
            <label className="label mt-4">
                Il motivo <span className="hint font-normal">(facoltativo, resta scritto)</span>
                <input value={note} onChange={(e) => onNote(e.target.value)} className="field mt-1.5" />
            </label>
            <div className="mt-6 grid gap-2">
                <button type="button" className="act-primary min-h-14" disabled={!armed || busy} onClick={onYes}>{busy ? "Un momento…" : yes}</button>
                <button type="button" className="act-text" onClick={onBack}>Torna indietro</button>
            </div>
        </>
    );
}
