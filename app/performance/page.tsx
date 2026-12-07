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
const weekFormat = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const writtenFormat = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
const numberFormat = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 });

function reportWeek(weekOf: string | null) {
    if (!weekOf) return null;
    const start = new Date(`${day(weekOf)}T00:00:00Z`);
    if (!Number.isFinite(start.getTime())) return null;
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 6);
    return weekFormat.formatRange(start, end);
}

function reportFacts(summary: string) {
    // The weekly writer's stable opening line. Older or unfamiliar formats
    // remain readable below, with no totals inferred from their appendix.
    const line = /^Week of \d{4}-\d{2}-\d{2}: (\d+) impressions, (\d+) clicks \(CTR (\d+(?:\.\d+)?%|n\/a)\), (\d+) sessions(?: \(([^)]+)\))? across /.exec(summary);
    if (!line) return [];
    const [, impressions, clicks, rate, sessions, source] = line;
    // The legacy writer prints 0 for missing additive metrics too.
    const vercel = source === "Vercel";
    return [
        ...(Number(impressions) > 0 ? [{ label: "Impressioni", value: numberFormat.format(Number(impressions)) }] : []),
        ...(Number(clicks) > 0 ? [{ label: "Clic", value: numberFormat.format(Number(clicks)) }] : []),
        ...(Number(impressions) > 0 && Number(clicks) > 0 && rate !== "n/a"
            ? [{ label: "CTR del report", value: `${numberFormat.format(Number(rate.slice(0, -1)))}%` }] : []),
        ...(source && Number(sessions) > 0 ? [{
            label: vercel ? "Somma dei visitatori per pagina (Vercel)" : `Sessioni (${source})`,
            value: numberFormat.format(Number(sessions)),
        }] : []),
    ];
}

const TREND_LABELS = { clicks: "clic", impressions: "impressioni" };

function reportComparisons(anomaly: string) {
    const matches = anomaly.matchAll(/(?:^|[;.]+\s*|\n)(clicks|impressions): (\d+(?:\.\d+)?) vs (\d+(?:\.\d+)?) baseline mean \(z=-?\d+(?:\.\d+)?\)/g);
    return Array.from(matches).flatMap(([, metric, current, baseline]) => {
        const value = Number(current);
        const reference = Number(baseline);
        if (!value || !reference || value === reference) return [];
        const change = numberFormat.format(Math.round(Math.abs(value / reference - 1) * 1_000) / 10);
        return `${numberFormat.format(value)} ${TREND_LABELS[metric as keyof typeof TREND_LABELS]}, ${change}% in ${value < reference ? "meno" : "più"} rispetto alla media delle 8 settimane considerate nel report (${numberFormat.format(reference)}).`;
    });
}

function NatasciaReading({ report }: { report: NatasciaReport }) {
    const facts = reportFacts(report.summary);
    const comparisons = reportComparisons(report.anomaly);
    const written = report.writtenAt ? new Date(report.writtenAt) : null;
    const interpretation = report.interpretation
        ?.replace(/^### (?:\*\*)?Readings(?:\*\*)?[ \t]*$/gim, "#### Cosa emerge")
        .replace(/^### (?:\*\*)?Where I would look first(?:\*\*)?[ \t]*$/gim, "#### Da controllare per primo");
    return (
        <div className="max-w-[74ch] space-y-4 break-words pb-5">
            {written && Number.isFinite(written.getTime()) && <p className="text-soft">Report del {writtenFormat.format(written)}</p>}
            {comparisons.length > 0 && (
                <ul className="space-y-2 text-[1.125rem] font-semibold">
                    {comparisons.map((text) => <li key={text}>{text}</li>)}
                </ul>
            )}
            {facts.length > 0 && (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-line py-3 sm:grid-cols-4">
                    {facts.map(({ label, value }) => (
                        <div key={label}>
                            <dt className="text-sm text-soft">{label}</dt>
                            <dd className="text-xl font-bold tabular">{value}</dd>
                        </div>
                    ))}
                </dl>
            )}
            {interpretation
                ? <div className="space-y-2">
                    <h3 className="font-semibold">Interpretazione di Natascia</h3>
                    <MarkdownBlock content={interpretation} />
                    {report.interpretationTruncated && <p className="text-soft">Qui è visibile solo un estratto dell’interpretazione.</p>}
                </div>
                : <p className="text-soft">Interpretazione non disponibile in questa lettura.</p>}
            {(report.editorial || report.summary || report.anomaly || report.silentPages || report.body) && (
                <details className="border-t border-line">
                    <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Dettaglio del report e dati per pagina</summary>
                    <div className="space-y-3 pb-3">
                        {report.editorial && <p className="font-semibold">{report.editorial}</p>}
                        {report.anomaly && <p><strong>Confronto con lo storico</strong> · {report.anomaly}</p>}
                        {report.silentPages && <p><strong>Pagine senza dati nella settimana</strong> · {report.silentPages}</p>}
                        {report.summary && <p className="whitespace-pre-line">{report.summary}</p>}
                        {report.body && <MarkdownBlock content={report.body} />}
                        {report.bodyTruncated && <p className="text-soft">Qui è visibile solo un estratto dei dati per pagina.</p>}
                    </div>
                </details>
            )}
        </div>
    );
}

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
            {state.reports.map((report, i) => {
                const period = reportWeek(report.weekOf);
                return (
                    <article key={report.id} className="border-t border-line first:border-t-0">
                        <button type="button" className="flex min-h-14 w-full items-center gap-3 py-3 text-left hover:underline" onClick={() => setOpen(open === i ? -1 : i)} aria-expanded={open === i}>
                            <span className="text-[1.25rem] font-bold tracking-[-0.015em]">{period ? `Dati del ${period}` : report.title}</span>
                        </button>
                        {open === i && <NatasciaReading report={report} />}
                    </article>
                );
            })}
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
