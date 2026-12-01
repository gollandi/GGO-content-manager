"use client";

import { useMemo, useState } from "react";
import type { PerformanceSnapshotRow } from "../../lib/notion/editorial";
import type { SocialAnalyticsSnapshot } from "../../lib/social/content-analytics";

type Platform = SocialAnalyticsSnapshot["platform"] | "TikTok";

const date = new Intl.DateTimeFormat("it-IT", { dateStyle: "medium", timeZone: "UTC" });
const dateTime = new Intl.DateTimeFormat("it-IT", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const number = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 });
const ratio = new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 2 });
const table = "w-full min-w-[44rem] tabular text-left [&_td]:border-t [&_td]:border-line [&_td]:py-2.5 [&_td]:pr-5 [&_td]:align-top [&_th]:pb-2 [&_th]:pr-5 [&_th]:font-semibold [&_th]:text-soft";

function metric(value: number | null, unit = "") {
    return value === null ? "Non disponibile" : `${number.format(value)}${unit}`;
}

function windowLabel(platform: Platform, week: string) {
    const start = new Date(week);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 6);
    const range = `${date.format(start)} – ${date.format(end)}`;
    return platform === "Instagram" ? `Pubblicati ${range}` : range;
}

function intentLabel(row: Extract<SocialAnalyticsSnapshot, { platform: "Instagram" }>) {
    if (row.format === null) return "Non disponibile: formato ignoto";
    if (row.format !== "reel") return "Solo per i reel";
    if (row.intentRate !== null) {
        return row.intentRate > 0 && row.intentRate < 0.0001 ? "<0,01%" : ratio.format(row.intentRate);
    }
    if (row.reach === 0) return "Non disponibile: nessun account raggiunto";
    if (!row.id && !row.url) return "Non disponibile: pubblicazione non riconosciuta";
    return "Non disponibile: mancano i conteggi";
}

export default function SocialAnalyticsPanel({
    rows, loading, error,
}: {
    rows: PerformanceSnapshotRow[];
    loading: boolean;
    error: string | null;
}) {
    const [platform, setPlatform] = useState<Platform>("Instagram");
    const [selectedWeek, setSelectedWeek] = useState("");
    const platformRows = useMemo(
        () => rows.flatMap((row) => row.social?.platform === platform ? [{ key: row.id, title: row.title, data: row.social }] : []),
        [rows, platform],
    );
    const weeks = [...new Set(platformRows.flatMap(({ data }) => data.weekOf ? [data.weekOf] : []))].sort().reverse();
    const week = weeks.includes(selectedWeek) ? selectedWeek : weeks[0];
    const undated = platformRows.filter(({ data }) => data.weekOf === null).length;
    const visible = platformRows.filter(({ data }) => data.weekOf === week);

    return (
        <section aria-labelledby="social-analytics" className="px-10 pt-9 max-sm:px-5">
            <h2 id="social-analytics" className="document-title mb-4 text-[1.75rem]">I post, uno per uno</h2>
            <div className="mb-4 flex flex-wrap gap-x-6 gap-y-3">
                <label className="flex flex-wrap items-center gap-2">
                    <span className="label">Canale</span>
                    <select className="field w-auto" value={platform} onChange={(event) => {
                        setPlatform(event.target.value as Platform);
                        setSelectedWeek("");
                    }}>
                        <option>Instagram</option>
                        <option>YouTube</option>
                        <option>TikTok</option>
                    </select>
                </label>
                {week && !loading && !error && (
                    <label className="flex flex-wrap items-center gap-2">
                        <span className="label">{platform === "Instagram" ? "Settimana di pubblicazione" : "Settimana dei numeri"}</span>
                        <select className="field w-auto" value={week} onChange={(event) => setSelectedWeek(event.target.value)}>
                            {weeks.map((value) => <option key={value} value={value}>{windowLabel(platform, value)}</option>)}
                        </select>
                    </label>
                )}
            </div>
            {platform === "TikTok" ? (
                <p>I numeri di TikTok non arrivano al cockpit. Per i video autorizzati, la Display API di TikTok dà visualizzazioni, mi piace e condivisioni.</p>
            ) : (
                <details className="mb-4 max-w-[65ch] text-soft">
                    <summary className="flex min-h-11 cursor-pointer items-center">Come si leggono questi numeri</summary>
                    <p>
                        {platform === "Instagram"
                            ? "Da Meta Graph, come li ha salvati la casa. I totali vanno dalla pubblicazione alla lettura, che può tardare. Tasso d’intento di un reel = (salvataggi + condivisioni) ÷ account raggiunti."
                            : "Da YouTube Analytics, come li ha salvati la casa. Riguardano la settimana scelta, dove ci sono. La durata media è in secondi e si basa sulle visualizzazioni con interazione."}
                    </p>
                </details>
            )}
            {platform !== "TikTok" && (
                loading ? <p className="text-soft" role="status">Carico i numeri…</p> :
                error ? <p className="notice" role="alert">Non riesco a caricare i numeri dei social.</p> :
                visible.length === 0 ? <p>Ancora nessun numero per {platform}.</p> : (
                    <div role="region" aria-label={`I numeri di ${platform}, post per post`} tabIndex={0} className="overflow-x-auto">
                        <table className={table}>
                            <caption className="sr-only">I numeri di {platform}, post per post, {windowLabel(platform, week)}</caption>
                            <thead><tr>
                                <th scope="col">{platform === "Instagram" ? "Post" : "Video"}</th>
                                {platform === "Instagram" ? <>
                                    <th scope="col">Tasso d’intento</th><th scope="col">Account raggiunti</th><th scope="col">Salvataggi</th>
                                    <th scope="col">Condivisioni</th><th scope="col">Mi piace</th>
                                </> : <>
                                    <th scope="col">Visualizzazioni</th><th scope="col">Tempo di visione</th>
                                    <th scope="col">Durata media</th><th scope="col">Mi piace</th>
                                </>}
                                <th scope="col">Letto il (UTC)</th>
                            </tr></thead>
                            <tbody>
                                {visible.map(({ key, title, data: row }) => (
                                    <tr key={key}>
                                        <td>
                                            {row.platform === "Instagram" ? <>
                                                {row.url
                                                    ? <a className="underline" href={row.url} target="_blank" rel="noopener noreferrer">{row.id ?? "Apri il post"}</a>
                                                    : <span>{row.id ?? "Post senza identificativo"}</span>}
                                                <div className="text-soft first-letter:uppercase">
                                                    {row.format ?? "Formato non indicato"}
                                                    {row.publishedAt && <> · <time dateTime={row.publishedAt}>{date.format(new Date(row.publishedAt))}</time></>}
                                                </div>
                                            </> : title || "Video senza titolo"}
                                        </td>
                                        {row.platform === "Instagram" ? <>
                                            <td>{intentLabel(row)}</td><td>{metric(row.reach)}</td><td>{metric(row.saves)}</td>
                                            <td>{metric(row.shares)}</td><td>{metric(row.likes)}</td>
                                        </> : <>
                                            <td>{metric(row.views)}</td><td>{metric(row.minutesWatched, " min")}</td>
                                            <td>{metric(row.averageViewDuration, " s")}</td><td>{metric(row.likes)}</td>
                                        </>}
                                        <td>{row.recordedAt ? <time dateTime={row.recordedAt}>{dateTime.format(new Date(row.recordedAt))}</time> : "Non disponibile"}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )
            )}
            {!loading && !error && undated > 0 && <p>{undated === 1 ? `Una riga di ${platform} non ha` : `${undated} righe di ${platform} non hanno`} una settimana leggibile.</p>}
        </section>
    );
}
