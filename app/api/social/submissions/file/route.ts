import { stat } from "node:fs/promises";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "../../../../../lib/auth/api-guard";
import { serveFile } from "../../../../../lib/media/serve";
import { readSubmission, submissionFile, SubmissionError } from "../../../../../lib/social/submissions";

/** One file of a proposed post, as the server prepared it: its owner's, or JJ's to see. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
    const auth = await requireAuth();
    if (!auth.authenticated) return auth.response;
    const q = req.nextUrl.searchParams;
    try {
        const s = await readSubmission(q.get("id") ?? "");
        // The same answer for "not yours" and "not there".
        if (!s || (auth.role !== "admin" && (auth.role !== "social" || s.operator.toLowerCase() !== auth.email.toLowerCase()))) {
            return NextResponse.json({ error: "Post sconosciuto" }, { status: 404 });
        }
        const found = submissionFile(s, q.get("name") ?? "");
        if (!found) return NextResponse.json({ error: "File sconosciuto" }, { status: 404 });
        const { size } = await stat(found.path);
        const type = found.file.kind === "video" ? "video/mp4" : "image/jpeg";
        const extra: Record<string, string> = q.get("download") === "1" ? { "content-disposition": `attachment; filename="${found.file.name}"` } : {};
        return serveFile(found.path, size, type, req.headers.get("range"), extra);
    } catch (err) {
        if (err instanceof SubmissionError) return NextResponse.json({ error: err.message }, { status: err.status });
        console.error("[social/submissions/file]", (err as Error).message);
        return NextResponse.json({ error: "Non riesco a leggere il file" }, { status: 500 });
    }
}
