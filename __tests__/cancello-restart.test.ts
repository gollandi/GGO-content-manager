// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const { query, retrieve, blocks } = vi.hoisted(() => ({ query: vi.fn(), retrieve: vi.fn(), blocks: vi.fn() }));
vi.mock("../lib/notion/client", () => ({ notion: { databases: { query }, pages: { retrieve }, blocks: { children: { list: blocks } } } }));
vi.mock("../lib/config", () => ({ notionConfig: { dbs: {
  ernestoDesk: () => "desk", contentCalendar: () => "calendar", contentAssetHouse: () => "website",
} } }));
vi.mock("../lib/sanity/clients", () => ({ ggomedRawClient: { fetch: vi.fn().mockResolvedValue([]) } }));
// Any fixture path counts as one of JJ's media trees; existence is still real.
vi.mock("../lib/cancello/paths", async (original) => ({
  ...(await original<typeof import("../lib/cancello/paths")>()), isPathWithinRoots: () => true,
}));
vi.mock("../lib/cancello/patches", () => ({ findPatchForAsset: () => null, patchAlreadyApplied: () => false, operationViews: () => [] }));

const REVISION = "2026-09-08T10:00:00.000Z";
const select = (name: string) => ({ type: "select", select: { name } });
const text = (value: string) => ({ type: "rich_text", rich_text: [{ plain_text: value }] });
const relations = (...ids: string[]) => ({ type: "relation", relation: ids.map((id) => ({ id })) });
const page = (id: string, extra: object = {}) => ({
  id, object: "page", last_edited_time: REVISION, created_time: REVISION, url: "",
  parent: { type: "database_id", database_id: "desk" },
  properties: { Item: text(id), Type: select("question"), Status: select("Pending"), ...extra },
});
let dir: string;
let rows: ReturnType<typeof page>[];
let changed: ReturnType<typeof page>[];
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "crawl-"));
  vi.stubEnv("COCKPIT_SNAPSHOT_DIR", dir);
  vi.useFakeTimers();
  query.mockReset(); retrieve.mockReset(); blocks.mockReset();
  rows = Array.from({ length: 233 }, (_, index) => page(`desk-${index}`, { "Media Assets": relations("shared-asset") }));
  changed = [];
  query.mockImplementation(async ({ database_id, start_cursor, filter }: { database_id: string; start_cursor?: string; filter?: { timestamp?: string } }) => {
    // The page cache's "edited since" check: only what the test says changed.
    if (filter?.timestamp === "last_edited_time") return { results: changed, next_cursor: null };
    const all = database_id === "desk" ? rows : [];
    const start = Number(start_cursor ?? 0);
    return { results: all.slice(start, start + 100), next_cursor: start + 100 < all.length ? String(start + 100) : null };
  });
  retrieve.mockResolvedValue(page("shared-asset", { "File Location": text("") }));
  blocks.mockResolvedValue({ results: [{ type: "paragraph", paragraph: { rich_text: [{ plain_text: "Fixture body" }] } }], next_cursor: null });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); fs.rmSync(dir, { recursive: true, force: true }); });

/** A server that has just restarted: the same disk, nothing in memory. */
async function restart() {
  vi.resetModules();
  const g = globalThis as { __ggoCockpitSnapshotsV1?: unknown; __ggoCancelloCrawlV1?: unknown };
  g.__ggoCockpitSnapshotsV1 = undefined;
  g.__ggoCancelloCrawlV1 = undefined;
  return import("../lib/cancello/state");
}
const file = () => path.join(dir, "cancello-crawl.json");
const reads = () => blocks.mock.calls.length + retrieve.mock.calls.length;
const crawl = async (server: Awaited<ReturnType<typeof restart>>) => server.loadCancelloState({ revalidate: true });



describe("what a restart remembers of the last crawl", () => {
  it("re-reads only what changed, and checks every source database", async () => {
    const before = await crawl(await restart());
    expect(reads()).toBe(234);
    const server = await restart();
    rows[0] = { ...rows[0], last_edited_time: "2026-09-08T10:02:00.000Z", properties: { ...rows[0].properties, Status: select("Approved") } };
    const after = await crawl(server);
    expect(reads()).toBe(235);
    expect(after.desk[0].status).toBe("Approved");
    expect(after.desk[1]).toEqual(before.desk[1]);
    expect(query.mock.calls.some(([a]) => (a as { filter?: { timestamp?: string } }).filter?.timestamp === "last_edited_time")).toBe(true);
  });

  it("uses the fresh copy of a linked page edited while the server was down", async () => {
    await crawl(await restart());
    const still = path.join(dir, "fresh.png");
    fs.writeFileSync(still, "");
    changed = [page("shared-asset", { "File Location": text(`file://${still}`) })];
    const after = await crawl(await restart());
    expect(after.desk[0].media).toHaveLength(1);
  });

  it("keeps what was read even when the crawl fails, so the next one is shorter", async () => {
    blocks.mockRejectedValueOnce(new Error("timeout"));
    await expect(crawl(await restart())).rejects.toThrow(/Incomplete/);
    const spent = reads();
    vi.advanceTimersByTime(61_000);
    await crawl(await restart());
    expect(reads() - spent).toBe(1);
  });

  it("is private, and refuses a damaged, foreign, future or day-old file", async () => {
    await crawl(await restart());
    expect(fs.statSync(file()).mode & 0o777).toBe(0o600);
    const good = fs.readFileSync(file(), "utf8");
    const spoil: (() => void)[] = [
      () => fs.writeFileSync(file(), good.slice(0, 400)),
      () => fs.writeFileSync(file(), good.replace("Fixture body", "Altered body")),
      () => vi.stubEnv("NOTION_API_KEY", "another workspace"),
      () => vi.setSystemTime(Date.now() - 3_600_000),
      () => vi.setSystemTime(Date.now() + 25 * 3_600_000),
    ];
    for (const act of spoil) {
      fs.writeFileSync(file(), good);
      act();
      const spent = reads();
      await crawl(await restart());
      expect(reads() - spent).toBe(234);
    }
  });

  it("an explicit full re-read forgets the file too, whoever restarts after it", async () => {
    const first = await restart();
    await crawl(first);
    blocks.mockRejectedValue(new Error("down"));
    await first.loadCancelloState({ refresh: true }).catch(() => {});
    blocks.mockResolvedValue({ results: [], next_cursor: null });
    vi.advanceTimersByTime(61_000);
    const spent = blocks.mock.calls.length;
    await crawl(await restart());
    expect(blocks.mock.calls.length - spent).toBe(233);
  });

  it("a full re-read asked of a server that has just started does not use it", async () => {
    await crawl(await restart());
    const spent = reads();
    await (await restart()).loadCancelloState({ refresh: true });
    expect(reads() - spent).toBe(234);
  });

  it("a disk that cannot be written does not fail the crawl", async () => {
    fs.mkdirSync(file());
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const state = await crawl(await restart());
    expect(state.desk).toHaveLength(233);
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });
});

describe("the kept crawl, piece by piece", () => {
  it("keeps what was read when the crawl itself breaks off", async () => {
    const usual = query.getMockImplementation()!;
    query.mockImplementation(async (args: { database_id: string; filter?: { timestamp?: string } }) => {
      if (args.database_id === "website" && !args.filter?.timestamp) {
        await vi.waitFor(() => expect(blocks).toHaveBeenCalledTimes(233));
        for (let i = 0; i < 20; i += 1) await Promise.resolve();
        throw new Error("Notion is down");
      }
      return usual(args);
    });
    await expect(crawl(await restart())).rejects.toThrow("Notion is down");
    query.mockImplementation(usual);
    vi.advanceTimersByTime(61_000);
    const spent = blocks.mock.calls.length;
    await crawl(await restart());
    expect(blocks.mock.calls.length - spent).toBeLessThan(10);
  });

  it("a full re-read removes the file before it reads, and route bundles share one memory", async () => {
    const one = await restart();
    await crawl(one);
    // Not through the file: it is gone, and still nothing is read again.
    fs.rmSync(file());
    vi.resetModules();
    const other = await import("../lib/cancello/state");
    const spent = reads();
    await crawl(other);
    expect(reads()).toBe(spent);
    let there: boolean | null = null;
    blocks.mockImplementation(async () => { there ??= fs.existsSync(file()); return { results: [], next_cursor: null }; });
    await other.loadCancelloState({ refresh: true });
    expect(there).toBe(false);
    expect(fs.existsSync(file())).toBe(true);
    one.resetCancelloCaches();
    expect(fs.existsSync(file())).toBe(false);
  });

  it("does not write again when nothing new was read, but renews the file now and then", async () => {
    const server = await restart();
    await crawl(server);
    const first = fs.readFileSync(file(), "utf8");
    vi.advanceTimersByTime(5 * 60_000);
    await crawl(server);
    expect(fs.readFileSync(file(), "utf8")).toBe(first);
    vi.advanceTimersByTime(26 * 60_000);
    await crawl(server);
    expect(fs.readFileSync(file(), "utf8")).not.toBe(first);
  });

  it("asks what changed since the last check, not since the first read, and asks again for a page not shared", async () => {
    const server = await restart();
    await crawl(server);
    const firstRead = Date.now();
    vi.advanceTimersByTime(31 * 60_000);
    await crawl(server);
    const checked = Date.now();
    retrieve.mockClear();
    await crawl(await restart());
    const since = query.mock.calls.map(([a]) => (a as { filter?: { last_edited_time?: { on_or_after: string } } }).filter?.last_edited_time?.on_or_after).filter(Boolean).at(-1)!;
    expect(Date.parse(since)).toBe(checked - 15 * 60_000);
    expect(Date.parse(since)).not.toBe(firstRead - 15 * 60_000);
    expect(retrieve).not.toHaveBeenCalled();
  });

  it("a page Notion did not share is asked for after a restart", async () => {
    retrieve.mockRejectedValueOnce(Object.assign(new Error("object_not_found"), { status: 404 }));
    await crawl(await restart());
    const spent = retrieve.mock.calls.length;
    await crawl(await restart());
    expect(retrieve.mock.calls.length).toBe(spent + 1);
  });

  it("reads nothing from another version, an old file or one in an unexpected shape", async () => {
    await restart();
    const store = await import("../lib/cancello/crawl-store");
    store.writeCrawl({ pages: null, bodies: [] });
    expect(store.readCrawl()).toEqual({ pages: null, bodies: [] });
    const good = fs.readFileSync(file(), "utf8");
    fs.writeFileSync(file(), good.replace('"version":1', '"version":0'));
    expect(store.readCrawl()).toBeNull();
    fs.writeFileSync(file(), good);
    vi.advanceTimersByTime(24 * 3_600_000 - 1);
    expect(store.readCrawl()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(store.readCrawl()).toBeNull();
    store.writeCrawl({ pages: { entries: [["a", null]], checkedAt: [] }, bodies: [["desk-0", { revision: REVISION, text: "half", at: Date.now() }]] });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const state = await crawl(await import("../lib/cancello/state"));
    expect(state.desk[0].body).toBe("Fixture body");
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });
});
