import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "../../../../lib/auth/api-guard";
import { readManifest } from "../../../../lib/media/inbox";
import { createSubmission, listSubmissions, SubmissionError, withdrawSubmission, type Submission, type SubmissionRequest } from "../../../../lib/social/submissions";
import { SHOWN, settleSubmissions, submissionProgress, type Progress } from "../../../../lib/social/submissions-notion";

/**
 * Finished posts, proposed by the social media manager.
 *  GET   their own (JJ: everyone's), with what became of each in the calendar
 *  POST  {act: "propose", …} | {act: "withdraw", id}
 *
 * Proposing publishes nothing and moves no status: the row is a Draft until
 * the house has checked it, and JJ's approval is still the publish act.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };

function shown(s: Submission, progress: Progress | null | undefined) {
    const { id, title, contentType, channels, caption, hashtags, date, note, createdAt, state, error, name } = s;
    return {
        id, title, contentType, channels, caption, hashtags, date, note, createdAt, state, error, name,
        files: s.files.map(({ name: file, kind, bytes }) => ({ name: file, kind, bytes })),
        withdrawable: (s.state === "processing" || s.state === "failed") && s.files.length === 0,
        status: progress?.status ?? null, notes: progress?.notes ?? "", unreadable: s.rowId !== null && progress === null,
    };
}

export async function GET() {
    const auth = await requireAuth();
    if (!auth.authenticated) return auth.response;
    if (auth.role !== "social" && auth.role !== "admin") return NextResponse.json({ error: "Not available for your role" }, { status: 403 });
    try {
        const all = (await listSubmissions()).filter((s) => auth.role === "admin" || s.operator.toLowerCase() === auth.email.toLowerCase());
        const progress = await submissionProgress();
        // A page left open moves the work along; the timer does it otherwise.
        if (all.some((s) => s.state === "processing")) void settleSubmissions().catch((err) => console.error("[social/submissions]", (err as Error).message));
        return NextResponse.json({ submissions: all.slice(0, SHOWN).map((s) => shown(s, progress[s.id])) }, { headers: noStore });
    } catch (err) {
        console.error("[social/submissions]", (err as Error).message);
        return NextResponse.json({ error: "Non riesco a leggere i tuoi post" }, { status: 502 });
    }
}

export async function POST(req: NextRequest) {
    const auth = await requireAuth();
    if (!auth.authenticated) return auth.response;
    if (auth.role !== "social") return NextResponse.json({ error: "Qui propone i post la social media manager." }, { status: 403 });
    let body: SubmissionRequest & { act?: unknown; id?: unknown };
    try {
        body = await req.json();
    } catch {
        return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
    }
    try {
        if (body.act === "withdraw") {
            const s = await withdrawSubmission(String(body.id ?? ""), auth.email);
            return NextResponse.json({ ok: true, submission: shown(s, null) }, { headers: noStore });
        }
        if (body.act !== "propose") return NextResponse.json({ error: "Unknown act" }, { status: 400 });
        if (!auth.houseHandle) return NextResponse.json({ error: "Non puoi ancora proporre post: JJ ti assegna un nome sulla bacheca della casa, in Impostazioni." }, { status: 409 });
        const s = await createSubmission(body, { handle: auth.houseHandle, name: auth.name, operator: auth.email }, readManifest);
        void settleSubmissions().catch((err) => console.error("[social/submissions]", (err as Error).message));
        return NextResponse.json({ ok: true, submission: shown(s, null) }, { status: 201, headers: noStore });
    } catch (err) {
        if (err instanceof SubmissionError) return NextResponse.json({ error: err.message }, { status: err.status });
        console.error("[social/submissions]", (err as Error).message);
        return NextResponse.json({ error: "Non sono riuscito a salvare il post" }, { status: 500 });
    }
}
