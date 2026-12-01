"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import HousePulse from "../../components/HousePulse";
import { PageHead } from "../../components/Ui";

// recharts (with its D3 deps) is a large bundle — load it only when the
// charts actually render, off the route's critical path.
const PortineriaCharts = dynamic(() => import("../../components/PortineriaCharts"), { ssr: false });
import { useNotionData } from "../../lib/hooks/useNotionData";
import type { PerformanceSnapshotRow } from "../../lib/notion/editorial";
import styles from "./page.module.css";

type DispatchState = Record<string, "idle" | "sending" | "sent" | "error">;

const numberFmt = new Intl.NumberFormat("en-GB");
const pctFmt = new Intl.NumberFormat("en-GB", {
    style: "percent",
    maximumFractionDigits: 1,
});

function n(value: number | null | undefined): number {
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function fmt(value: number | null | undefined): string {
    return numberFmt.format(n(value));
}

function fmtPct(value: number | null | undefined): string {
    const safe = n(value);
    return pctFmt.format(safe > 1 ? safe / 100 : safe);
}

function dateKey(value: string | null): string {
    return value?.slice(0, 10) || "No week";
}

/** The fallback key is data (it is also written into the brief); only the shown form is Italian. */
function weekLabel(value: string | null): string {
    const key = dateKey(value);
    return key === "No week" ? "Senza settimana" : key;
}

function nextImpactDate(): string {
    const date = new Date();
    date.setDate(date.getDate() + 28);
    return date.toISOString().slice(0, 10);
}

function subscribeMounted() {
    return () => undefined;
}

function clientMounted() {
    return true;
}

function serverMounted() {
    return false;
}

function sourceForNeed(row: PerformanceSnapshotRow): "Search" | "Internal" {
    const source = `${row.source ?? ""} ${row.channel ?? ""}`.toLowerCase();
    return source.includes("search") || source.includes("semrush") || source.includes("google")
        ? "Search"
        : "Internal";
}

function signalScore(row: PerformanceSnapshotRow): number {
    const impressions = n(row.impressions);
    const clicks = n(row.clicks);
    const sessions = n(row.sessions);
    const ctr = row.ctr !== null ? n(row.ctr) : impressions > 0 ? clicks / impressions : 0;
    const position = n(row.averagePosition);
    const demand = Math.log10(Math.max(impressions, sessions, 1));
    const weakCtr = ctr > 0 && ctr < 0.025 ? 2 : 0;
    const noClickDemand = impressions >= 100 && clicks === 0 ? 3 : 0;
    const nearPageOne = position >= 4 && position <= 20 ? 2 : 0;
    return demand + weakCtr + noClickDemand + nearPageOne;
}

function buildBrief(row: PerformanceSnapshotRow): string {
    const source = [row.source, row.channel].filter(Boolean).join(" / ") || "unknown source";
    return [
        `Signal from La Portineria: ${row.title}`,
        `Source: ${source}`,
        `Week: ${dateKey(row.weekOf)}`,
        `Impressions: ${fmt(row.impressions)}`,
        `Clicks: ${fmt(row.clicks)}`,
        `CTR: ${fmtPct(row.ctr)}`,
        row.averagePosition !== null ? `Average position: ${row.averagePosition}` : "",
        row.sessions !== null ? `Sessions: ${fmt(row.sessions)}` : "",
        row.engagementRate !== null ? `Engagement rate: ${fmtPct(row.engagementRate)}` : "",
        "",
        "Operational ask: decide whether this signal needs a content refresh, a new page, a social follow-up, or no action.",
    ]
        .filter(Boolean)
        .join("\n");
}

export default function PortineriaPage() {
    const { data: rows, loading, error } = useNotionData<PerformanceSnapshotRow>(
        "/api/notion/performance-snapshot"
    );
    const [dispatch, setDispatch] = useState<DispatchState>({});
    const mounted = useSyncExternalStore(subscribeMounted, clientMounted, serverMounted);

    const sortedRows = useMemo(
        () =>
            [...rows].sort((a, b) => {
                const week = dateKey(b.weekOf).localeCompare(dateKey(a.weekOf));
                return week || signalScore(b) - signalScore(a);
            }),
        [rows]
    );

    const prioritySignals = useMemo(
        () =>
            sortedRows
                .filter((row) => signalScore(row) >= 3)
                .slice(0, 8),
        [sortedRows]
    );

    const totals = useMemo(() => {
        const impressions = rows.reduce((sum, row) => sum + n(row.impressions), 0);
        const clicks = rows.reduce((sum, row) => sum + n(row.clicks), 0);
        const sessions = rows.reduce((sum, row) => sum + n(row.sessions), 0);
        const engagementRows = rows.filter((row) => row.engagementRate !== null);
        const engagement =
            engagementRows.length > 0
                ? engagementRows.reduce((sum, row) => sum + n(row.engagementRate), 0) /
                  engagementRows.length
                : 0;

        return {
            rows: rows.length,
            impressions,
            clicks,
            sessions,
            ctr: impressions > 0 ? clicks / impressions : 0,
            engagement,
        };
    }, [rows]);

    const weeklyTrend = useMemo(() => {
        const grouped = new Map<string, { week: string; impressions: number; clicks: number; sessions: number }>();
        rows.forEach((row) => {
            const week = dateKey(row.weekOf);
            const current = grouped.get(week) ?? { week, impressions: 0, clicks: 0, sessions: 0 };
            current.impressions += n(row.impressions);
            current.clicks += n(row.clicks);
            current.sessions += n(row.sessions);
            grouped.set(week, current);
        });
        return Array.from(grouped.values()).sort((a, b) => a.week.localeCompare(b.week)).slice(-12);
    }, [rows]);

    const channelMix = useMemo(() => {
        const grouped = new Map<string, { channel: string; signals: number; clicks: number; sessions: number }>();
        rows.forEach((row) => {
            const channel = row.channel || row.source || "Unknown";
            const current = grouped.get(channel) ?? { channel, signals: 0, clicks: 0, sessions: 0 };
            current.signals += 1;
            current.clicks += n(row.clicks);
            current.sessions += n(row.sessions);
            grouped.set(channel, current);
        });
        return Array.from(grouped.values())
            .sort((a, b) => b.clicks + b.sessions - (a.clicks + a.sessions))
            .slice(0, 8);
    }, [rows]);

    async function sendToErnesto(row: PerformanceSnapshotRow) {
        setDispatch((state) => ({ ...state, [row.id]: "sending" }));
        const res = await fetch("/api/notion/content-needs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                need: `Portineria signal: ${row.title}`.slice(0, 180),
                source: sourceForNeed(row),
                details: buildBrief(row),
                successDefinition:
                    "Impact improves on the originating metric, or JJ records no-action after review.",
                impactReviewDate: nextImpactDate(),
            }),
        });
        setDispatch((state) => ({ ...state, [row.id]: res.ok ? "sent" : "error" }));
    }

    return (
        <div className={styles.page}>
            <PageHead
                title="La Portineria"
                lead="Banco di ingresso dei segnali esterni. Legge il performance snapshot scritto dagli ingester di Ernesto e lo smista nel ciclo operativo, senza duplicare il dato analitico."
            />
            <div className={styles.body}>
                <HousePulse />

                <div className={styles.summaryGrid}>
                    <div className={styles.summaryCard}>
                        <div className={styles.summaryLabel}>Segnali</div>
                        <div className={styles.summaryValue}>{loading ? "…" : totals.rows}</div>
                        <div className={styles.summaryNote}>righe del performance snapshot</div>
                    </div>
                    <div className={styles.summaryCard}>
                        <div className={styles.summaryLabel}>Impression</div>
                        <div className={styles.summaryValue}>{loading ? "…" : fmt(totals.impressions)}</div>
                        <div className={styles.summaryNote}>copertura search e social</div>
                    </div>
                    <div className={styles.summaryCard}>
                        <div className={styles.summaryLabel}>Clic</div>
                        <div className={styles.summaryValue}>{loading ? "…" : fmt(totals.clicks)}</div>
                        <div className={styles.summaryNote}>CTR ponderato {fmtPct(totals.ctr)}</div>
                    </div>
                    <div className={styles.summaryCard}>
                        <div className={styles.summaryLabel}>Sessioni</div>
                        <div className={styles.summaryValue}>{loading ? "…" : fmt(totals.sessions)}</div>
                        <div className={styles.summaryNote}>traffico lato GA4</div>
                    </div>
                    <div className={styles.summaryCard}>
                        <div className={styles.summaryLabel}>Da smistare</div>
                        <div className={styles.summaryValue}>{loading ? "…" : prioritySignals.length}</div>
                        <div className={styles.summaryNote}>candidati operativi forti</div>
                    </div>
                </div>

                {error && (
                    <div className="notice mb-6" role="alert">
                        Performance snapshot non disponibile: {error}
                    </div>
                )}

                <div className={styles.grid}>
                    <section className={styles.panel}>
                        <div className={styles.panelHeader}>
                            <h2 className={styles.panelTitle}>Segnali nel tempo</h2>
                            <span className={styles.panelLabel}>Ultime 12 settimane</span>
                        </div>
                        <div className={styles.chartGrid}>
                            {mounted && (
                                <PortineriaCharts
                                    weeklyTrend={weeklyTrend}
                                    channelMix={channelMix}
                                    chartBoxClassName={styles.chartBox}
                                />
                            )}
                        </div>
                    </section>

                    <section className={styles.panel}>
                        <div className={styles.panelHeader}>
                            <h2 className={styles.panelTitle}>Da smistare</h2>
                            <span className={styles.panelLabel}>Dalla Portineria a Ernesto</span>
                        </div>
                        <div className={styles.signalList}>
                            {!loading && prioritySignals.length === 0 && (
                                <p className={styles.empty}>Nessun segnale prioritario nello snapshot corrente.</p>
                            )}
                            {prioritySignals.map((row) => {
                                const state = dispatch[row.id] ?? "idle";
                                return (
                                    <article key={row.id} className={styles.signalCard}>
                                        <div className={styles.signalTop}>
                                            <div>
                                                <h3 className={styles.signalTitle}>{row.title || "(senza titolo)"}</h3>
                                                <p className={styles.signalMeta}>
                                                    {weekLabel(row.weekOf)} · {[row.source, row.channel].filter(Boolean).join(" / ") || "Fonte sconosciuta"}
                                                </p>
                                            </div>
                                            <span className={styles.score}>punteggio {signalScore(row).toFixed(1)}</span>
                                        </div>
                                        <div className={styles.signalStats}>
                                            <div className={styles.metric}>
                                                <span className={styles.metaLabel}>Impr.</span>
                                                <strong>{fmt(row.impressions)}</strong>
                                            </div>
                                            <div className={styles.metric}>
                                                <span className={styles.metaLabel}>Clic</span>
                                                <strong>{fmt(row.clicks)}</strong>
                                            </div>
                                            <div className={styles.metric}>
                                                <span className={styles.metaLabel}>CTR</span>
                                                <strong>{fmtPct(row.ctr)}</strong>
                                            </div>
                                            <div className={styles.metric}>
                                                <span className={styles.metaLabel}>Pos.</span>
                                                <strong>{row.averagePosition ?? "-"}</strong>
                                            </div>
                                        </div>
                                        <div className={styles.actions}>
                                            <button
                                                className="act-outline"
                                                disabled={state === "sending" || state === "sent"}
                                                onClick={() => sendToErnesto(row)}
                                                type="button"
                                            >
                                                {state === "sending"
                                                    ? "Smisto…"
                                                    : state === "sent"
                                                      ? "Smistato"
                                                      : "Smista a Ernesto"}
                                            </button>
                                            <span className={state === "error" ? "font-semibold text-alarm" : styles.statusLine} role={state === "error" ? "alert" : undefined}>
                                                {state === "error"
                                                    ? "Scrittura non riuscita: controlla sessione e permessi."
                                                    : "Crea una Content Need, non una copia dei dati analytics."}
                                            </span>
                                        </div>
                                    </article>
                                );
                            })}
                        </div>
                    </section>
                </div>

                <section className={styles.panel}>
                    <div className={styles.panelHeader}>
                        <h2 className={styles.panelTitle}>Registro segnali</h2>
                        <span className={styles.panelLabel}>{sortedRows.length} righe</span>
                    </div>
                    <div className={styles.tableWrap} role="region" aria-label="Tabella, scorre di lato" tabIndex={0}>
                        <table className={styles.table}>
                            <thead>
                                <tr>
                                    <th>Segnale</th>
                                    <th>Settimana</th>
                                    <th>Fonte</th>
                                    <th>Impr.</th>
                                    <th>Clic</th>
                                    <th>CTR</th>
                                    <th>Pos. media</th>
                                    <th>Sessioni</th>
                                    <th>Eng.</th>
                                </tr>
                            </thead>
                            <tbody>
                                {sortedRows.slice(0, 80).map((row) => (
                                    <tr key={row.id}>
                                        <td className={styles.rowTitle}>{row.title || "(senza titolo)"}</td>
                                        <td>{weekLabel(row.weekOf)}</td>
                                        <td>{[row.source, row.channel].filter(Boolean).join(" / ") || "-"}</td>
                                        <td>{fmt(row.impressions)}</td>
                                        <td className={n(row.clicks) === 0 && n(row.impressions) > 0 ? styles.negative : ""}>
                                            {fmt(row.clicks)}{n(row.clicks) === 0 && n(row.impressions) > 0 ? " (nessun clic)" : ""}
                                        </td>
                                        <td>{fmtPct(row.ctr)}</td>
                                        <td>{row.averagePosition ?? "-"}</td>
                                        <td>{fmt(row.sessions)}</td>
                                        <td>{row.engagementRate === null ? "-" : fmtPct(row.engagementRate)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        {sortedRows.length > 80 && (
                            <p className={styles.empty}>Mostro i primi 80 segnali dello snapshot corrente.</p>
                        )}
                    </div>
                </section>
            </div>
        </div>
    );
}
