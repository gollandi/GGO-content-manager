"use client";

import { useEffect, useMemo, useState } from "react";
import { PageHead } from "../../components/Ui";
import MarkdownBlock from "../../components/MarkdownBlock";
import { useNotionData } from "../../lib/hooks/useNotionData";
import type { PerformanceSnapshotRow } from "../../lib/notion/editorial";
import type { NatasciaReport } from "../../lib/notion/natascia";
import { day, summariseWeek } from "../../lib/social/views";
import { dayLabel } from "../../lib/social/submission-state";
import SocialAnalyticsPanel from "./SocialAnalyticsPanel";

/**
 * Performance — read-only. Natascia's weekly readings and the Performance
 * Snapshot the house ingests every Sunday (Search Console, GA4, Meta,
 * YouTube, Vercel, Beehiiv). Nothing here writes; deciding what to do with a
 * signal is a brief to the house (Briefs) or a note to JJ.
 */

const table = "w-full min-w-[34rem] tabular [&_td]:border-t [&_td]:border-line [&_td]:py-2.5 [&_td]:pr-5 [&_th]:pb-2 [&_th]:pr-5 [&_th]:text-left [&_th]:font-semibold [&_th]:text-soft";

const fmt = (v: number | null) => (v === null ? "n.d." : v.toLocaleString("it-IT"));
const pct = (v: number | null) => (v === null ? "n.d." : `${(v * (v <= 1 ? 100 : 1)).toFixed(1)}%`);
function NatasciaPanel() {
    const [state, setState] = useState<{ reports: NatasciaReport[]; error: string | null; loading: boolean }>({ reports: [], error: null, loading: true });
    const [open, setOpen] = useState(0);
    useEffect(() => {
        let cancelled = false;
        fetch("/api/natascia/weekly")
            .then(async (res) => {
                const json = await res.json().catch(() => ({}));
                if (cancelled) return;
                if (!res.ok) setState({ reports: [], error: json.error || `Caricamento non riuscito (${res.status})`, loading: false });
                else setState({ reports: json.reports ?? [], error: null, loading: false });
            })
            .catch(() => !cancelled && setState({ reports: [], error: "Non riesco a caricare i report di Natascia", loading: false }));
        return () => { cancelled = true; };
    }, []);

    if (state.loading) return <p>Carico le letture di Natascia…</p>;
    if (state.error) return <p role="alert">{state.error}</p>;
    if (state.reports.length === 0) return <p>Ancora nessuna lettura settimanale.</p>;
    return (
        <div>
            {state.reports.map((r, i) => (
                <article key={r.id} className="border-t border-line first:border-t-0">
                    <button type="button" className="flex min-h-14 w-full flex-wrap items-baseline gap-x-3 py-3 text-left hover:underline" onClick={() => setOpen(open === i ? -1 : i)} aria-expanded={open === i}>
                        <span className="text-[1.25rem] font-bold tracking-[-0.015em]">{r.title}</span>
                        <span>settimana del {dayLabel(day(r.weekOf)) ?? day(r.weekOf)}</span>
                    </button>
                    {open === i && (
                        <div className="max-w-[65ch] space-y-3 pb-5">
                            {r.editorial && <p className="text-[1.125rem] font-semibold">{r.editorial}</p>}
                            {r.summary && <p>{r.summary}</p>}
                            {r.anomaly && <p><strong>Anomalia:</strong> {r.anomaly}</p>}
                            {r.silentPages && <p><strong>Pagine silenziose:</strong> {r.silentPages}</p>}
                            {r.body && <MarkdownBlock content={r.body} />}
                            {r.bodyTruncated && <p className="text-soft">La lettura è più lunga di quanto mostra questa pagina.</p>}
                        </div>
                    )}
                </article>
            ))}
        </div>
    );
}

export default function PerformancePage() {
    const { data: rows, loading, error } = useNotionData<PerformanceSnapshotRow>("/api/notion/performance-snapshot");
    const otherRows = useMemo(() => rows.filter((row) => !row.social), [rows]);
    const week = useMemo(() => summariseWeek(otherRows), [otherRows]);
    const latestRows = useMemo(
        () => otherRows.filter((r) => day(r.weekOf) === week.latest).sort((a, b) => (b.impressions ?? 0) - (a.impressions ?? 0)),
        [otherRows, week.latest],
    );

    return (
        <div className="pb-12">
            <PageHead title="Risultati" lead="Come sono andati i canali e il sito. Solo da leggere: se qualcosa va cambiato, manda un brief." />

            <section className="field-mint px-10 py-8 max-sm:px-5" aria-labelledby="natascia">
                <h2 id="natascia" className="document-title mb-2 text-[1.75rem]">Che cosa dice Natascia</h2>
                <NatasciaPanel />
            </section>

            <SocialAnalyticsPanel rows={rows} loading={loading} error={error} />

            <section className="px-10 pt-9 max-sm:px-5" aria-labelledby="fonti">
                <h2 id="fonti" className="document-title mb-4 text-[1.75rem]">Il resto, per fonte{week.latest ? <span className="font-normal text-soft"> settimana del {dayLabel(week.latest) ?? week.latest}</span> : ""}</h2>
                {loading ? <p className="text-soft">Carico…</p> : error ? <p className="notice" role="alert">{error}</p> : week.bySource.length === 0 ? <p>Ancora nessun numero.</p> : (
                    <div className="overflow-x-auto" role="region" aria-label="Numeri per fonte" tabIndex={0}>
                        <table className={table}>
                            <thead><tr><th scope="col">Fonte</th><th scope="col">Righe</th><th scope="col">Impressioni</th><th scope="col">Clic</th><th scope="col">Sessioni</th></tr></thead>
                            <tbody>
                                {week.bySource.map(([source, s]) => (
                                    <tr key={source}><td className="font-semibold">{source}</td><td>{s.rows}</td><td>{fmt(s.impressions)}</td><td>{fmt(s.clicks)}</td><td>{fmt(s.sessions)}</td></tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
                {!loading && !error && latestRows.length > 0 && (
                    <details className="mt-6">
                        <summary className="flex min-h-12 cursor-pointer items-center font-semibold">Pagina per pagina ({latestRows.length})</summary>
                        <div className="overflow-x-auto" role="region" aria-label="Numeri pagina per pagina" tabIndex={0}>
                            <table className={table}>
                                <thead><tr><th scope="col">Pagina o contenuto</th><th scope="col">Fonte</th><th scope="col">Canale</th><th scope="col">Impressioni</th><th scope="col">Clic</th><th scope="col">Clic su impressioni</th><th scope="col">Posizione</th><th scope="col">Sessioni</th><th scope="col">Coinvolgimento</th></tr></thead>
                                <tbody>
                                    {latestRows.map((r) => (
                                        <tr key={r.id}>
                                            <td className="font-semibold">{r.title}</td><td>{r.source ?? "n.d."}</td><td>{r.channel ?? "n.d."}</td>
                                            <td>{fmt(r.impressions)}</td><td>{fmt(r.clicks)}</td><td>{pct(r.ctr)}</td>
                                            <td>{r.averagePosition ?? "n.d."}</td><td>{fmt(r.sessions)}</td><td>{pct(r.engagementRate)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </details>
                )}
            </section>
        </div>
    );
}
