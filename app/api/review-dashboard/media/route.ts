import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { requireAuth } from "../../../../lib/auth/api-guard";
import { loadCancelloStateWithin } from "../../../../lib/cancello/state";
import { calendarMediaPaths } from "../../../../lib/cancello/view";
import {
    IMAGE_EXTS, IMAGE_MIME, VIDEO_EXTS, VIDEO_MIME, isPathWithinRoots, resolveLocalMediaPath,
} from "../../../../lib/cancello/paths";

/**
 * Local media for Il Cancello, served natively — images inline, videos with
 * Range support so the browser can seek. Path-guarded to JJ's own media
 * trees (~/GGOMed, ~/Movies); nothing else is readable through this route.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function toWebStream(stream: fs.ReadStream): ReadableStream {
    return Readable.toWeb(stream) as ReadableStream;
}

async function serveLocalMedia(req: NextRequest): Promise<NextResponse> {
    const auth = await requireAuth();
    if (!auth.authenticated) return auth.response;

    const recorded = req.nextUrl.searchParams.get("path");
    if (!recorded) return new NextResponse("path required", { status: 400 });
    if (auth.role === "social") {
        // Only what the social register shows (lib/cancello/view.ts).
        let shown: Set<string>;
        try {
            shown = calendarMediaPaths(await loadCancelloStateWithin());
        } catch {
            return new NextResponse("media list unavailable, try again", { status: 503 });
        }
        if (!shown.has(recorded)) return new NextResponse("forbidden", { status: 403 });
    }
    // Recorded paths are Mac-absolute; on the VPS they land under the synced
    // media tree. The guard applies to the path actually read.
    const p = resolveLocalMediaPath(recorded);
    if (!isPathWithinRoots(p)) return new NextResponse("forbidden", { status: 403 });

    let stat: fs.Stats;
    try {
        stat = fs.statSync(p);
    } catch {
        return new NextResponse("not found", { status: 404 });
    }

    const ext = path.extname(p).toLowerCase();
    // "Scarica": the same file, saved instead of shown. The name is ours:
    // header-safe characters only.
    const asDownload: Record<string, string> = req.nextUrl.searchParams.get("download") === "1"
        ? { "content-disposition": `attachment; filename="${path.basename(p).replace(/[^A-Za-z0-9._-]+/g, "-")}"` }
        : {};

    if (IMAGE_EXTS.has(ext)) {
        return new NextResponse(toWebStream(fs.createReadStream(p)), {
            status: 200,
            headers: { "content-type": IMAGE_MIME[ext], "content-length": String(stat.size), ...asDownload },
        });
    }

    if (!VIDEO_EXTS.has(ext)) return new NextResponse("unsupported", { status: 415 });
    const type = VIDEO_MIME[ext] || "application/octet-stream";

    const range = req.headers.get("range");
    if (range) {
        const m = /bytes=(\d*)-(\d*)/.exec(range) || [];
        const start = m[1] ? parseInt(m[1], 10) : 0;
        const end = m[2] ? parseInt(m[2], 10) : stat.size - 1;
        if (start > end || end >= stat.size) {
            return new NextResponse(null, {
                status: 416,
                headers: { "content-range": `bytes */${stat.size}` },
            });
        }
        return new NextResponse(toWebStream(fs.createReadStream(p, { start, end })), {
            status: 206,
            headers: {
                "content-range": `bytes ${start}-${end}/${stat.size}`,
                "accept-ranges": "bytes",
                "content-length": String(end - start + 1),
                "content-type": type,
            },
        });
    }

    return new NextResponse(toWebStream(fs.createReadStream(p)), {
        status: 200,
        headers: {
            "content-length": String(stat.size),
            "content-type": type,
            "accept-ranges": "bytes",
            ...asDownload,
        },
    });
}

export async function GET(req: NextRequest) {
    return serveLocalMedia(req);
}
