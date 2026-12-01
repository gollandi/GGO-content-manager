"use client";

import { useMemo, useState } from "react";
import { useNotionData } from "../../lib/hooks/useNotionData";
import { dayLabel } from "../../lib/social/submission-state";
import { PageHead } from "../../components/Ui";
import { filterPages, pageUrl, type PublicPage } from "../../lib/social/views";

/**
 * Website — every page of ggomed.co.uk the house registers, with its state,
 * read-only. Changing a page is the website team's work and publishing it is
 * JJ's (in Sanity); from here a page is looked at, and anything worth
 * changing becomes a brief.
 */

export default function WebsitePage() {
    const { data: items, loading, error } = useNotionData<PublicPage>("/api/social/pages");
    const [term, setTerm] = useState("");
    const [status, setStatus] = useState("All");
    const statuses = useMemo(() => ["All", ...[...new Set(items.map((i) => i.status))].sort()], [items]);
    const shown = useMemo(() => filterPages(items, term, status), [items, term, status]);

    return (
        <div className="pb-12">
            <PageHead title="Pagine del sito" lead="Ogni pagina di ggomed.co.uk e il suo stato. Solo da leggere: se qualcosa va cambiato, manda un brief." />
            <div className="px-10 max-sm:px-5">
                <div className="mb-5 grid grid-cols-[minmax(0,1fr)_auto] gap-3 max-sm:grid-cols-1">
                    <input type="search" aria-label="Cerca pagine" placeholder="Cerca per titolo o indirizzo" value={term} onChange={(e) => setTerm(e.target.value)} className="field" />
                    <select aria-label="Filtra per stato" value={status} onChange={(e) => setStatus(e.target.value)} className="field">
                        {statuses.map((s) => <option key={s} value={s}>{s === "All" ? "Tutti gli stati" : s}</option>)}
                    </select>
                </div>
                {loading ? <p className="text-soft">Carico…</p> : error ? <p className="notice" role="alert">{error}</p> : (
                    <>
                        <p className="mb-2 text-soft" role="status">{shown.length} di {items.length} pagine</p>
                        <ul>
                            {shown.map((i) => {
                                const url = pageUrl(i.slug);
                                return (
                                    <li key={i.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 border-t border-line py-3 max-sm:grid-cols-1">
                                        <p className="min-w-0 font-semibold">{url ? <a className="underline" href={url} target="_blank" rel="noreferrer">{i.title}</a> : i.title}</p>
                                        <p>{[i.contentType, i.status].filter(Boolean).join(", ")}</p>
                                        <p className="text-soft">
                                            {i.lastReviewed ? `Rivista ${dayLabel(i.lastReviewed.slice(0, 10), true)}` : "Revisione non indicata"}
                                            {i.lastEditedTime ? `, modificata ${dayLabel(i.lastEditedTime, true)}` : ""}
                                        </p>
                                    </li>
                                );
                            })}
                        </ul>
                    </>
                )}
            </div>
        </div>
    );
}
