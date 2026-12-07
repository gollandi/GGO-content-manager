// @vitest-environment happy-dom
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import PerformancePage from "../app/performance/page";
import { projectSocialSnapshot } from "../lib/social/content-analytics";

const weekOf = "2026-11-09";
const base = {
    channel: "Instagram",
    source: "Meta Graph",
    weekOf,
    recordedAt: "2026-11-16T03:00:30Z",
    postUrl: null,
    format: null,
    views: null,
    minutesWatched: null,
};

function reel(metrics: Record<string, unknown>) {
    return projectSocialSnapshot({
        ...base,
        rawPayload: JSON.stringify({
            id: "17900000000000000",
            mediaType: "REELS",
            timestamp: "2026-11-12T15:00:00+0000",
            permalink: "https://www.instagram.com/reel/example/?igsh=tracking#fragment",
            caption: "Fixture caption",
            insightsError: "Fixture provider diagnostics",
            metrics,
        }),
    });
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("projects only allow-listed native fields and computes the rate with reported zeroes", () => {
    expect(reel({ reach: 200, saved: 0, shares: 4, likes: 8, comments: 9 })).toEqual({
        platform: "Instagram", source: "Meta Graph", origin: "snapshot", weekOf,
        recordedAt: "2026-11-16T03:00:30.000Z", id: "17900000000000000",
        url: "https://www.instagram.com/reel/example/", format: "reel",
        publishedAt: "2026-11-12T15:00:00.000Z",
        reach: 200, saves: 0, shares: 4, likes: 8, intentRate: 0.02,
    });
    expect(reel({ reach: 200, saved: 0, shares: 0 })).toMatchObject({ intentRate: 0 });
    expect(reel({ reach: 200, saved: 0 })).toMatchObject({ shares: null, intentRate: null });
    expect(reel({ reach: 0, saved: 7, shares: 1 })).toMatchObject({ reach: 0, intentRate: null });
    expect(reel({ reach: 200, saved: "0", shares: 2 })).toMatchObject({ saves: null, intentRate: null });
});

it("keeps malformed legacy data missing, checks publication links and declines other sources", () => {
    expect(projectSocialSnapshot({
        ...base, weekOf: "2026-02-30", postUrl: "https://www.instagram.com.example/reel/example",
        format: "REELS", rawPayload: '{"metrics":',
    })).toMatchObject({ id: null, url: null, weekOf: null, reach: null, intentRate: null });
    expect(projectSocialSnapshot({
        ...base, format: "FEED", rawPayload: '{"id":"123","metrics":{"reach":20,"saved":1,"shares":0}}',
    })).toMatchObject({ format: "feed", intentRate: null });
    expect(projectSocialSnapshot({ ...base, source: "Buffer", rawPayload: "{}" })).toBeUndefined();
});

it("keeps YouTube views and watch time in their native units and strips unrelated fields", () => {
    expect(projectSocialSnapshot({
        ...base,
        channel: "YouTube",
        source: "YouTube Analytics",
        views: 42,
        rawPayload: '{"videoId":"Example0987","views":23,"minutesWatched":4.5,"averageViewDuration":7,"likes":0,"comments":9,"url":"https://example.invalid"}',
    })).toEqual({
        platform: "YouTube", source: "YouTube Analytics", origin: "snapshot",
        recordedAt: "2026-11-16T03:00:30.000Z", weekOf,
        views: 42, minutesWatched: 4.5, averageViewDuration: 7, likes: 0,
    });
});

it("shows native fixtures in the Results room and distinguishes the reporting windows", async () => {
    const instagram = reel({ reach: 200, saved: 0, shares: 4 });
    const youtube = projectSocialSnapshot({
        ...base, channel: "YouTube", source: "YouTube Analytics", views: 42,
        rawPayload: '{"videoId":"Example0987","averageViewDuration":7}',
    });
    const fetch = vi.fn(async (path: string) => ({
        ok: true,
        json: async () => path === "/api/natascia/weekly" ? { reports: [] } : [
            { id: "newer", title: "Feed fixture", impressions: 20, weekOf: "2026-11-16", social: projectSocialSnapshot({
                ...base, weekOf: "2026-11-16", format: "FEED",
                rawPayload: '{"id":"123","metrics":{"reach":20}}',
            }) },
            { id: "older", title: "Reel fixture", impressions: 200, weekOf, social: instagram },
            { id: "tiny", title: "Tiny rate fixture", weekOf, social: projectSocialSnapshot({
                ...base, format: "REELS", rawPayload: '{"id":"456","metrics":{"reach":30000,"saved":0,"shares":1}}',
            }) },
            { id: "yt", title: "Video fixture", weekOf, social: youtube },
        ],
    }));
    vi.stubGlobal("fetch", fetch);

    render(<PerformancePage />);
    const panel = screen.getByRole("region", { name: "I post, uno per uno" });
    expect(await within(panel).findByText("Solo per i reel")).toBeTruthy();
    expect(await screen.findByText("Ancora nessuna lettura settimanale.")).toBeTruthy();
    expect(screen.queryByText("Feed fixture")).toBeNull();
    fireEvent.change(within(panel).getByRole("combobox", { name: "Settimana di pubblicazione" }), { target: { value: weekOf } });
    expect(within(panel).getByText("2%")).toBeTruthy();
    expect(within(panel).getByText("<0,01%")).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "17900000000000000" }).getAttribute("href")).toBe("https://www.instagram.com/reel/example/");
    expect(within(panel).getByText(/come li ha salvati la casa/)).toBeTruthy();

    const platform = within(panel).getByRole("combobox", { name: "Canale" });
    fireEvent.change(platform, { target: { value: "YouTube" } });
    expect(within(panel).getByRole("combobox", { name: "Settimana dei numeri" })).toBeTruthy();
    expect(within(panel).getByText("42")).toBeTruthy();
    expect(within(panel).getByText("7 s")).toBeTruthy();
    expect(within(panel).getByText("Video fixture")).toBeTruthy();
    expect(within(panel).getByText(/visualizzazioni con interazione/)).toBeTruthy();
    expect(within(panel).queryByRole("link")).toBeNull();
    expect(within(panel).getAllByRole("cell", { name: "Non disponibile" })).toHaveLength(2);
    fireEvent.change(platform, { target: { value: "TikTok" } });
    expect(within(panel).getByText(/numeri di TikTok non arrivano/)).toBeTruthy();
    expect(within(panel).queryByRole("table")).toBeNull();
    expect(fetch.mock.calls.map(([path]) => path).sort()).toEqual(["/api/natascia/weekly", "/api/notion/performance-snapshot"]);
});

it("returns native metrics and provenance through the signed-in social snapshot route", async () => {
    vi.stubEnv("NOTION_PERFORMANCE_SNAPSHOT_DB", "performance-fixture");
    const query = vi.fn(async () => ({
        next_cursor: null,
        results: [{
            id: "fixture-page",
            created_time: "2026-11-16T03:00:30.000Z",
            properties: {
                Channel: { type: "select", select: { name: "Instagram" } },
                Source: { type: "select", select: { name: "Meta Graph" } },
                "Week Of": { type: "date", date: { start: weekOf } },
                "Media Product Type": { type: "select", select: { name: "REELS" } },
                "Post URL": { type: "url", url: "https://www.instagram.com/reel/fixture/" },
                "Intent Rate": { type: "number", number: 0.75 },
                "Raw Payload": { type: "rich_text", rich_text: [
                    { plain_text: '{"id":"17900000000000000","caption":"Discard this text",' },
                    { plain_text: '"metrics":{"reach":200,"saved":0,"shares":4,"comments":9}}' },
                ] },
            },
        }],
    }));
    vi.doMock("../lib/notion/client", () => ({ notion: { databases: { query } } }));
    vi.doMock("../lib/auth/api-guard", () => ({
        requireAuth: async () => ({ authenticated: true, role: "social" }),
    }));
    try {
        const { GET } = await import("../app/api/notion/performance-snapshot/route");
        const response = await GET();
        expect(response.status).toBe(200);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");
        expect(query).toHaveBeenCalledWith(expect.objectContaining({ database_id: "performance-fixture" }));
        const rows = await response.json();
        expect(rows).toHaveLength(1);
        expect(rows[0].social).toEqual({
            platform: "Instagram", source: "Meta Graph", origin: "snapshot", weekOf,
            id: "17900000000000000", url: "https://www.instagram.com/reel/fixture/",
            format: "reel", publishedAt: null, recordedAt: "2026-11-16T03:00:30.000Z",
            reach: 200, saves: 0, shares: 4, likes: null, intentRate: 0.02,
        });
        expect(JSON.stringify(rows)).not.toMatch(/Raw Payload|Discard this text|comments/);
    } finally {
        vi.doUnmock("../lib/notion/client");
        vi.doUnmock("../lib/auth/api-guard");
        vi.unstubAllEnvs();
    }
});


it("puts Natascia's measured signal ahead of the technical appendix", async () => {
    vi.stubGlobal("fetch", vi.fn(async (path: string) => ({
        ok: true,
        json: async () => path === "/api/natascia/weekly" ? { reports: [{
            id: "week-23", title: "Weekly report — 2026-11-23", weekOf: "2026-11-23",
            writtenAt: "2026-12-04T08:00:00Z",
            editorial: "Something broke the eight-week pattern this week — clicks.",
            summary: "Week of 2026-11-23: 348896 impressions, 2553 clicks (CTR 0.73%), 3737 sessions (Vercel) across 108 asset(s) with recorded activity. Top performer: fixture.\n\nBehaviour (Vercel): cookie_banner_shown.",
            anomaly: "clicks: 2553 vs 3361.13 baseline mean (z=-2.13)",
            silentPages: "some-page", body: "Technical event appendix.", bodyTruncated: false,
            interpretation: "### Readings\n- Compare like-for-like search traffic.", interpretationTruncated: false,
        }] } : [],
    })));

    render(<PerformancePage />);
    const panel = within(screen.getByRole("region", { name: "Che cosa dice Natascia" }));
    expect(await panel.findByText("Clic")).toBeTruthy();
    expect(panel.getByText(/24% in meno rispetto alla media delle 8 settimane considerate nel report/)).toBeTruthy();
    expect(panel.getByText(/23.*29 novembre 2026/)).toBeTruthy();
    expect(panel.getByText(/Report del 4 dicembre 2026/)).toBeTruthy();
    expect(panel.getByText("Somma dei visitatori per pagina (Vercel)")).toBeTruthy();
    expect(panel.getByRole("heading", { name: "Cosa emerge", level: 4 })).toBeTruthy();
    expect(panel.getByText("Compare like-for-like search traffic.").closest("details")).toBeNull();
    expect(panel.getByText("Technical event appendix.").closest("details")?.open).toBe(false);
});

it("keeps an unrecognised historical report available without guessing a measured signal", async () => {
    vi.stubGlobal("fetch", vi.fn(async (path: string) => ({
        ok: true,
        json: async () => path === "/api/natascia/weekly" ? { reports: [{
            id: "legacy", title: "Earlier reading", weekOf: null,
            summary: "An unfamiliar format.", editorial: "", anomaly: "", silentPages: "", body: "", bodyTruncated: false,
        }] } : [],
    })));
    render(<PerformancePage />);
    const panel = within(screen.getByRole("region", { name: "Che cosa dice Natascia" }));
    expect(await panel.findByText("Interpretazione non disponibile in questa lettura.")).toBeTruthy();
    expect(panel.getByText("An unfamiliar format.").closest("details")?.open).toBe(false);
    expect(panel.queryByText("Clic")).toBeNull();
});

it("does not promote ambiguous zero totals or source-less sessions as measured metrics", async () => {
    vi.stubGlobal("fetch", vi.fn(async (path: string) => ({
        ok: true,
        json: async () => path === "/api/natascia/weekly" ? { reports: [{
            id: "week-zero", title: "Weekly report", weekOf: "2026-11-23",
            summary: "Week of 2026-11-23: 0 impressions, 0 clicks (CTR n/a), 0 sessions across 0 asset(s) with recorded activity.",
            anomaly: "clicks: 0 vs 100 baseline mean (z=-2.5)", editorial: "", silentPages: "", body: "", bodyTruncated: false,
        }] } : [],
    })));
    render(<PerformancePage />);
    const panel = within(screen.getByRole("region", { name: "Che cosa dice Natascia" }));
    expect(await panel.findByText("Interpretazione non disponibile in questa lettura.")).toBeTruthy();
    expect(panel.queryByText("Clic")).toBeNull();
    expect(panel.queryByText(/100% in meno/)).toBeNull();
});
