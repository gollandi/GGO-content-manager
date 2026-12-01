import fs from "node:fs";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";

/** A whole file or the byte range asked for, so a browser can seek a video. */
export function serveFile(file: string, size: number, type: string, range: string | null, extra: Record<string, string> = {}): NextResponse {
    const base = { "content-type": type, "accept-ranges": "bytes", "cache-control": "private, no-store", "x-content-type-options": "nosniff", ...extra };
    const body = (opts?: { start: number; end: number }) => Readable.toWeb(fs.createReadStream(file, opts)) as ReadableStream;
    const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range) : null;
    if (m && (m[1] || m[2])) {
        const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
        const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
        if (start > end || start >= size) return new NextResponse(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
        return new NextResponse(body({ start, end }), { status: 206, headers: { ...base, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) } });
    }
    return new NextResponse(body(), { status: 200, headers: { ...base, "content-length": String(size) } });
}
