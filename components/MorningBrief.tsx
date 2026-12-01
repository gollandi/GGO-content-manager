"use client";

import { useState } from "react";
import { usePreparedBrief } from "../lib/briefing/use-prepared-brief";
import type { Narrative } from "../lib/briefing/policy";
import { morningFallback } from "../lib/briefing/fallback";
import { NarrativeAccount } from "./NarrativeAccount";
import MarkdownBlock from "./MarkdownBlock";

/**
 * The morning brief, as the night left it. One card at the top of La Casa
 * di Ernesto: what the 07:00 job concluded, with the hour it was written.
 * Warns when the page is older than a day — a silent brief is itself
 * a finding.
 */

interface BriefPayload {
    configured: boolean;
    url: string | null;
    lastEditedAt: string | null;
    markdown: string;
    narrative?: Narrative;
    error?: string;
}

const briefPending = (brief: BriefPayload) => brief.narrative?.status === "pending";

const STALE_AFTER_MS = 26 * 60 * 60 * 1000;

function formatWhen(value: string | null): string {
    if (!value) return "";
    const d = new Date(value);
    if (!Number.isFinite(d.getTime())) return value;
    return new Intl.DateTimeFormat("it-IT", {
        weekday: "short",
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
    }).format(d);
}

export default function MorningBrief() {
    const { data: brief, loading, error, reload } = usePreparedBrief<BriefPayload>("/api/ernesto/brief", briefPending);
    const [open, setOpen] = useState(true);

    if (brief && !brief.configured) return null; // room degrades silently when no page id is set

    const stale = brief?.lastEditedAt ? Date.now() - new Date(brief.lastEditedAt).getTime() > STALE_AFTER_MS : false;

    return (
        <section className="field-stone mb-4 p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 className="text-[1.25rem] font-bold">
                    {brief?.lastEditedAt ? `Brief del mattino, scritto ${formatWhen(brief.lastEditedAt)}` : "Brief del mattino"}
                </h3>
                <div className="flex items-center gap-1">
                    {brief?.url && (
                        <a href={brief.url} target="_blank" rel="noreferrer" className="act-text">
                            Apri in Notion
                        </a>
                    )}
                    <button type="button" onClick={() => setOpen((v) => !v)} className="act-text">
                        {open ? "Chiudi" : "Apri"}
                    </button>
                </div>
            </div>
            {stale && (
                <p className="notice mt-2">
                    Il brief non è stato riscritto da più di un giorno: il job delle 07:00 potrebbe non essere partito.
                </p>
            )}
            {error && <p className="notice mt-2">{error} <button type="button" onClick={() => void reload()} className="act-text">Riprova</button></p>}
            {loading && !brief && <p className="mt-3 text-soft">Leggo il brief…</p>}
            {open && brief && brief.markdown && (
                <div className="mt-4 border-t border-line pt-4">
                    <NarrativeAccount narrative={brief.narrative ?? { paragraphs: morningFallback(brief.markdown), status: "basic", generatedAt: null }} />
                    <details className="mt-4 border-t border-line pt-3">
                        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Testo originale e riferimenti</summary>
                        <div className="mt-3 max-h-[28rem] overflow-y-auto"><MarkdownBlock content={brief.markdown} /></div>
                    </details>
                </div>
            )}
            {open && brief && brief.configured && !brief.markdown && !brief.error && (
                <p className="mt-3 text-soft">La pagina del brief è vuota.</p>
            )}
        </section>
    );
}
