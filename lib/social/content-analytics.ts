/** Public, aggregate-only projection of the house's native analytics snapshots. */
export type SocialContentAnalytics =
    | {
        platform: "Instagram";
        source: "Meta Graph";
        id: string | null;
        url: string | null;
        format: "reel" | "carousel" | "feed" | "story" | "image" | "video" | null;
        publishedAt: string | null;
        reach: number | null;
        saves: number | null;
        shares: number | null;
        likes: number | null;
        intentRate: number | null;
    }
    | {
        platform: "YouTube";
        source: "YouTube Analytics";
        views: number | null;
        minutesWatched: number | null;
        averageViewDuration: number | null;
        likes: number | null;
    };

export type SocialAnalyticsSnapshot = SocialContentAnalytics & {
    recordedAt: string | null;
    weekOf: string | null;
    origin: "snapshot";
};

interface SnapshotFields {
    channel: string | null;
    source: string | null;
    rawPayload: string;
    format: string | null;
    postUrl: string | null;
    views: number | null;
    minutesWatched: number | null;
    recordedAt: string;
    weekOf: string | null;
}

function object(value: unknown): Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
}

function parsePayload(value: string): Record<string, unknown> {
    try {
        return object(JSON.parse(value));
    } catch {
        return {};
    }
}

function count(value: unknown): number | null {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function measurement(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function dateTime(value: unknown): string | null {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(value)) return null;
    const millis = Date.parse(value);
    return Number.isFinite(millis) ? new Date(millis).toISOString() : null;
}

function dateOnly(value: string | null): string | null {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    return dateTime(`${value}T00:00:00Z`)?.slice(0, 10) === value ? value : null;
}

function instagramLink(value: unknown): string | null {
    if (typeof value !== "string") return null;
    try {
        const url = new URL(value);
        const path = /^\/(p|reel|tv)\/([A-Za-z0-9_-]{1,64})\/?$/.exec(url.pathname);
        if (url.origin !== "https://www.instagram.com" && url.origin !== "https://instagram.com") return null;
        if (url.username || url.password || !path) return null;
        return `https://www.instagram.com/${path[1]}/${path[2]}/`;
    } catch {
        return null;
    }
}

function instagramFormat(value: unknown): Extract<SocialContentAnalytics, { platform: "Instagram" }>["format"] {
    switch (value) {
        case "REELS": return "reel";
        case "CAROUSEL_ALBUM": return "carousel";
        case "FEED": return "feed";
        case "STORY": return "story";
        case "IMAGE": return "image";
        case "VIDEO": return "video";
        default: return null;
    }
}

export function projectSocialSnapshot(fields: SnapshotFields): SocialAnalyticsSnapshot | undefined {
    const instagram = fields.channel === "Instagram" && fields.source === "Meta Graph";
    const youtube = fields.channel === "YouTube" && fields.source === "YouTube Analytics";
    if (!instagram && !youtube) return undefined;

    const payload = parsePayload(fields.rawPayload);
    const stamp = {
        origin: "snapshot" as const,
        recordedAt: dateTime(fields.recordedAt),
        weekOf: dateOnly(fields.weekOf),
    };

    if (instagram) {
        const metrics = object(payload.metrics);
        const id = typeof payload.id === "string" && /^\d{1,32}$/.test(payload.id) ? payload.id : null;
        const url = instagramLink(fields.postUrl) ?? instagramLink(payload.permalink);
        const format = instagramFormat(fields.format) ?? instagramFormat(payload.mediaType);
        const reach = count(metrics.reach);
        const saves = count(metrics.saved);
        const shares = count(metrics.shares);
        // Historical Intent Rate cells allow a missing numerator component.
        // Recalculate from the three counts in the same native observation.
        const intentRate = (id || url) && format === "reel" && reach !== null && reach > 0 && saves !== null && shares !== null
            ? (saves + shares) / reach
            : null;
        return {
            ...stamp, platform: "Instagram", source: "Meta Graph", id, url, format,
            publishedAt: dateTime(payload.timestamp), reach, saves, shares, likes: count(metrics.likes), intentRate,
        };
    }

    // Channel-owner analytics do not establish that a video is public.
    return {
        ...stamp, platform: "YouTube", source: "YouTube Analytics",
        views: count(fields.views) ?? count(payload.views),
        minutesWatched: measurement(fields.minutesWatched) ?? measurement(payload.minutesWatched),
        averageViewDuration: measurement(payload.averageViewDuration),
        likes: count(payload.likes),
    };
}
