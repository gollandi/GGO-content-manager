// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { GET } from "../app/api/board/sync/route";
import { submit, waitForPending } from "../lib/board/store";

let root: string;
beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "ggo-wait-"));
    process.env.COCKPIT_BOARD_DIR = root;
    process.env.COCKPIT_SERVICE_TOKEN = "test-token";
});
afterEach(() => {
    delete process.env.COCKPIT_BOARD_DIR;
    delete process.env.COCKPIT_SERVICE_TOKEN;
    rmSync(root, { recursive: true, force: true });
});

const write = () => submit({
    mode: "open", id: "d-1", date: new Date().toISOString(), threadId: "brief-diletta-wait", to: "ernesto", lang: "en",
    body: "Please plan three reels for December on varicocele.",
}, new Date(), "diletta");
const ask = (wait: string, token = "test-token") =>
    GET(new NextRequest(`http://localhost/api/board/sync?wait=${wait}`, { headers: { authorization: `Bearer ${token}` } }));

describe("the Mac waits for post", () => {
    it("answers as soon as someone writes, with the number and nothing else", async () => {
        const answer = waitForPending(5_000, undefined, 20);
        await write();
        expect(await answer).toBe(1);
        expect(await (await ask("5")).json()).toEqual({ waited: true, count: 1 });
    });

    it("answers zero when the time is up, and stops when the caller leaves", async () => {
        expect(await (await ask("0")).json()).toEqual({ waited: true, count: 0 });
        const gone = new AbortController();
        const started = Date.now();
        const answer = waitForPending(5_000, gone.signal, 20);
        gone.abort();
        expect(await answer).toBe(0);
        expect(Date.now() - started).toBeLessThan(1_000);
    });

    it("is for the service token only, and refuses a wait that is not a number", async () => {
        expect((await ask("5", "wrong")).status).toBe(401);
        expect((await ask("soon")).status).toBe(400);
        expect((await ask("-1")).status).toBe(400);
        expect((await ask("0")).headers.get("cache-control")).toBe("private, no-store");
    });

    it("never holds past its cap, and lets go when the caller does", async () => {
        vi.useFakeTimers();
        try {
            const answer = ask("300");
            await vi.advanceTimersByTimeAsync(26_000);
            expect(await (await answer).json()).toEqual({ waited: true, count: 0 });
        } finally { vi.useRealTimers(); }
        const gone = new AbortController();
        gone.abort();
        const started = Date.now();
        await GET(new NextRequest("http://localhost/api/board/sync?wait=20", { headers: { authorization: "Bearer test-token" }, signal: gone.signal }));
        expect(Date.now() - started).toBeLessThan(1_000);
    });
});
