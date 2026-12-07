// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { createBodyCache, type BodyRead } from "../lib/cancello/body-cache";

const REVISION = "2026-09-08T10:00:00.000Z";
afterEach(() => vi.useRealTimers());

describe("versioned Desk body reads", () => {
  it("reuses unchanged bodies but immediately reads a changed page revision", async () => {
    const cache = createBodyCache();
    const fetcher = vi.fn().mockResolvedValueOnce({ text: "old" }).mockResolvedValueOnce({ text: "edited" });
    expect(await cache.reader()("page", REVISION, fetcher)).toMatchObject({ text: "old" });
    expect(await cache.reader()("page", REVISION, fetcher)).toMatchObject({ text: "old" });
    expect(await cache.reader()("page", "2026-09-08T10:01:00.000Z", fetcher)).toMatchObject({ text: "edited" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("bypasses bodies for an explicit refresh and after the age limit", async () => {
    vi.useFakeTimers();
    const cache = createBodyCache({ ttlMs: 100 });
    const fetcher = vi.fn().mockResolvedValueOnce({ text: "one" }).mockResolvedValueOnce({ text: "two" }).mockResolvedValueOnce({ text: "three" });
    await cache.reader()("page", REVISION, fetcher);
    expect(await cache.reader(true)("page", REVISION, fetcher)).toMatchObject({ text: "two" });
    vi.advanceTimersByTime(100);
    expect(await cache.reader()("page", REVISION, fetcher)).toMatchObject({ text: "three" });
  });

  it("never caches a body whose revision is under two minutes old", async () => {
    // Notion rounds last_edited_time to the minute: an append later in the
    // same minute keeps the same revision, so a young body may be partial.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-16T10:01:30.000Z"));
    const cache = createBodyCache();
    const fetcher = vi.fn().mockResolvedValueOnce({ text: "partial" }).mockResolvedValueOnce({ text: "whole" }).mockResolvedValue({ text: "later" });
    const young = "2026-11-16T10:01:00.000Z";
    expect(await cache.reader()("page", young, fetcher)).toMatchObject({ text: "partial" });
    expect(await cache.reader()("page", young, fetcher)).toMatchObject({ text: "whole" });
    vi.setSystemTime(new Date("2026-11-16T10:03:01.000Z"));
    expect(await cache.reader()("page", young, fetcher)).toMatchObject({ text: "later" });
    expect(await cache.reader()("page", young, fetcher)).toMatchObject({ text: "later" });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("never caches a failure or an unknown page revision", async () => {
    const cache = createBodyCache();
    const fetcher = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ text: "body" });
    await expect(cache.reader()("page", REVISION, fetcher)).rejects.toThrow("offline");
    expect(await cache.reader()("page", REVISION, fetcher)).toMatchObject({ text: "body" });
    await cache.reader()("unknown", "", fetcher);
    await cache.reader()("unknown", "", fetcher);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it("refreshes legacy text for questions that require block coverage and keeps it for other rows", async () => {
    const cache = createBodyCache();
    cache.restore([["legacy", { revision: REVISION, text: "old preview", at: Date.now() }]]);
    const fetcher = vi.fn().mockResolvedValue({ text: "current preview", complete: false, links: [] });
    const read = cache.reader();
    expect(await read("legacy", REVISION, fetcher)).toMatchObject({ text: "old preview" });
    expect(fetcher).not.toHaveBeenCalled();
    expect(await read("legacy", REVISION, fetcher, true)).toEqual({ text: "current preview", complete: false, links: [] });
    expect(await read("legacy", REVISION, fetcher, true)).toEqual({ text: "current preview", complete: false, links: [] });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("cannot refill the cache from a crawl created before invalidation", async () => {
    const cache = createBodyCache();
    const oldReader = cache.reader();
    cache.clear();
    await oldReader("page", REVISION, async () => ({ text: "obsolete" }));
    expect(await cache.reader()("page", REVISION, async () => ({ text: "current" }))).toMatchObject({ text: "current" });
  });

  it("cannot refill from a body request already in flight at invalidation", async () => {
    const cache = createBodyCache();
    let resolve!: (value: BodyRead) => void;
    const read = cache.reader()("page", REVISION, () => new Promise<BodyRead>((yes) => { resolve = yes; }));
    cache.clear();
    resolve({ text: "obsolete" });
    await read;
    expect(await cache.reader()("page", REVISION, async () => ({ text: "current" }))).toMatchObject({ text: "current" });
  });

  it("evicts least recently used bodies and skips oversized entries", async () => {
    const cache = createBodyCache({ maxEntries: 2 });
    const fetcher = vi.fn().mockResolvedValue({ text: "body" });
    const read = cache.reader();
    await read("a", REVISION, fetcher);
    await read("b", REVISION, fetcher);
    await read("a", REVISION, fetcher);
    await read("c", REVISION, fetcher);
    await read("b", REVISION, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(4);
    const large = vi.fn().mockResolvedValue({ text: "x".repeat(20_001) });
    await read("large", REVISION, large);
    await read("large", REVISION, large);
    expect(large).toHaveBeenCalledTimes(2);
  });
});
