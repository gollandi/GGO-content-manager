import { stat } from "node:fs/promises";
import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { serveFile } from "../../../../../lib/media/serve";
import { listSubmissions, readSubmission, submissionFile, SubmissionError } from "../../../../../lib/social/submissions";
import { markPulled } from "../../../../../lib/social/submissions-notion";

/**
 * The Mac takes its copy of a proposed post's files, where the house's agents
 * and its staging read them (ernesto-agents-house
 * operations/social-submission-pull.js, run with the board bridge).
 * Service token only.
 *  GET            what has not been taken yet
 *  GET ?id=&name= one file
 *  POST {id}      taken and verified
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function serviceTokenOk(req: NextRequest): boolean {
    const expected = process.env.COCKPIT_SERVICE_TOKEN;
    if (!expected) return false;
    const given = Buffer.from(req.headers.get("authorization") ?? "");
    const want = Buffer.from(`Bearer ${expected}`);
    return given.length === want.length && timingSafeEqual(given, want);
}
const denied = () => NextResponse.json({ error: "Service token required" }, { status: 401 });
const noStore = { "Cache-Control": "private, no-store" };

function failed(err: unknown): NextResponse {
    if (err instanceof SubmissionError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[social/submissions/sync]", (err as Error).message);
    return NextResponse.json({ error: "Could not read the submissions" }, { status: 500 });
}

export async function GET(req: NextRequest) {
    if (!serviceTokenOk(req)) return denied();
    try {
        const id = req.nextUrl.searchParams.get("id");
        if (id === null) {
            const waiting = (await listSubmissions()).filter((s) => s.files.length > 0 && !s.pulledAt && s.state !== "withdrawn");
            return NextResponse.json({ submissions: waiting.map((s) => ({ id: s.id, files: s.files })) }, { headers: noStore });
        }
        const s = await readSubmission(id);
        const found = s ? submissionFile(s, req.nextUrl.searchParams.get("name") ?? "") : null;
        if (!found) return NextResponse.json({ error: "unknown file" }, { status: 404 });
        const { size } = await stat(found.path);
        return serveFile(found.path, size, found.file.kind === "video" ? "video/mp4" : "image/jpeg", null);
    } catch (err) {
        return failed(err);
    }
}

export async function POST(req: NextRequest) {
    if (!serviceTokenOk(req)) return denied();
    let body: { id?: unknown };
    try { body = await req.json(); } catch { return NextResponse.json({ error: "Body must be JSON" }, { status: 400 }); }
    try {
        const s = await markPulled(String(body.id ?? ""));
        return NextResponse.json({ ok: true, pulledAt: s.pulledAt }, { headers: noStore });
    } catch (err) {
        return failed(err);
    }
}
