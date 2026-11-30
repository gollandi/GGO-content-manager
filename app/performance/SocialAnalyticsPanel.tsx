"use client";

import { useMemo, useState } from "react";
import type { PerformanceSnapshotRow } from "../../lib/notion/editorial";
import type { SocialAnalyticsSnapshot } from "../../lib/social/content-analytics";

type Platform = SocialAnalyticsSnapshot["platform"] | "TikTok";

const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
const dateTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });
const ratio = new Intl.NumberFormat("en-GB", { style: "percent", maximumFractionDigits: 2 });
const table = "w-full text-left [&_td]:border-t [&_td]:border-paper-edge [&_td]:py-2 [&_td]:pr-4 [&_td]:align-top [&_th]:pb-2 [&_th]:pr-4";

function metric(value: number | null, unit = "") {
    return value === null ? "Unavailable" : `${number.format(value)}${unit}`;
}

function windowLabel(platform: Platform, week: string) {
    const start = new Date(week);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 6);
    const range = `${date.format(start)} to ${date.format(end)}`;
    return platform === "Instagram" ? `Published ${range}` : range;
}

function intentLabel(row: Extract<SocialAnalyticsSnapshot, { platform: "Instagram" }>) {
    if (row.format === null) return "Unavailable · format unknown";
    if (row.format !== "reel") return "Reels only";
    if (row.intentRate !== null) {
        return row.intentRate > 0 && row.intentRate < 0.0001 ? "<0.01%" : ratio.format(row.intentRate);
    }
    if (row.reach === 0) return "Unavailable · zero reach";
    if (!row.id && !row.url) return "Unavailable · publication unidentified";
    return "Unavailable · missing counts";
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
        <section aria-labelledby="social-analytics" className="paper mb-5 border border-paper-edge p-5 text-sm leading-relaxed text-paper-foreground">
            <h2 id="social-analytics" className="column-label column-label-paper mb-2">Social content performance</h2>
            <div className="mb-3 flex flex-wrap gap-x-5 gap-y-2">
                <label className="flex flex-wrap items-center gap-2">
                    Platform
                    <select className="border border-paper-edge bg-transparent px-2 py-1" value={platform} onChange={(event) => {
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
                        {platform === "Instagram" ? "Publication week" : "Requested reporting week"}
                        <select className="border border-paper-edge bg-transparent px-2 py-1" value={week} onChange={(event) => setSelectedWeek(event.target.value)}>
                            {weeks.map((value) => <option key={value} value={value}>{windowLabel(platform, value)}</option>)}
                        </select>
                    </label>
                )}
            </div>
            {platform === "TikTok" ? (
                <p>TikTok metrics are unavailable in the Cockpit. For authorised videos, the TikTok Display API offers views, likes and shares.</p>
            ) : (
                <p className="mb-2 text-paper-foreground-soft">
                    {platform === "Instagram"
                        ? "Meta Graph · stored native snapshot. Totals run from publication to collection, which can lag. Reel Intent Rate = (saves + shares) ÷ reach (accounts reached)."
                        : "YouTube Analytics · stored native snapshot. Figures cover the requested week where available. Average view duration is reported in seconds and based on engaged views."}
                </p>
            )}
            {platform !== "TikTok" && (
                loading ? <p role="status">Loading the social snapshot…</p> :
                error ? <p role="alert">The social snapshot could not be loaded.</p> :
                visible.length === 0 ? <p>No {platform} snapshot is available.</p> : (
                    <div role="region" aria-label={`${platform} per-publication metrics`} tabIndex={0} className="overflow-x-auto">
                        <table className={table}>
                            <caption className="sr-only">{platform} aggregate metrics per publication for {windowLabel(platform, week)}</caption>
                            <thead><tr>
                                <th scope="col">{platform === "Instagram" ? "Publication" : "Video"}</th>
                                {platform === "Instagram" ? <>
                                    <th scope="col">Intent Rate</th><th scope="col">Reach</th><th scope="col">Saves</th>
                                    <th scope="col">Shares</th><th scope="col">Likes</th>
                                </> : <>
                                    <th scope="col">Views</th><th scope="col">Watch time</th>
                                    <th scope="col">Average view duration</th><th scope="col">Likes</th>
                                </>}
                                <th scope="col">Snapshot recorded (UTC)</th>
                            </tr></thead>
                            <tbody>
                                {visible.map(({ key, title, data: row }) => (
                                    <tr key={key}>
                                        <td>
                                            {row.platform === "Instagram" ? <>
                                                {row.url
                                                    ? <a className="underline" href={row.url} target="_blank" rel="noopener noreferrer">{row.id ?? "Open publication"}</a>
                                                    : <span>{row.id ?? "Publication ID unavailable"}</span>}
                                                <div className="capitalize text-paper-foreground-soft">
                                                    {row.format ?? "Format unavailable"}
                                                    {row.publishedAt && <> · <time dateTime={row.publishedAt}>{date.format(new Date(row.publishedAt))}</time></>}
                                                </div>
                                            </> : title || "Video title unavailable"}
                                        </td>
                                        {row.platform === "Instagram" ? <>
                                            <td>{intentLabel(row)}</td><td>{metric(row.reach)}</td><td>{metric(row.saves)}</td>
                                            <td>{metric(row.shares)}</td><td>{metric(row.likes)}</td>
                                        </> : <>
                                            <td>{metric(row.views)}</td><td>{metric(row.minutesWatched, " min")}</td>
                                            <td>{metric(row.averageViewDuration, " s")}</td><td>{metric(row.likes)}</td>
                                        </>}
                                        <td>{row.recordedAt ? <time dateTime={row.recordedAt}>{dateTime.format(new Date(row.recordedAt))}</time> : "Unavailable"}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )
            )}
            {!loading && !error && undated > 0 && <p>{undated} {platform} {undated === 1 ? "record has" : "records have"} no usable week.</p>}
        </section>
    );
}
