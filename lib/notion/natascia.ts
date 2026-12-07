/**
 * Natascia's weekly readings (📊 Natascia Weekly Reports), read-only.
 *
 * One row per week, written after the late Search Console revision. The
 * interpretive slot adds a section to the row's body. The cockpit shows the
 * newest few, with the interpretation kept clear of the technical excerpt,
 * to the people who plan social work. This module holds no write call.
 */
import type { BlockObjectResponse, PageObjectResponse, QueryDatabaseResponse } from "@notionhq/client/build/src/api-endpoints";
import { notion } from "./client";
import { notionConfig } from "../config";
import { cached } from "../cache";
import { blockToMarkdown } from "./brief";
import * as x from "./extract";

const TTL_MS = 30 * 60 * 1000; // written weekly
/** A body longer than this is cut, and the cut is said. */
const MAX_BODY_CHARS = 12_000;

export interface NatasciaReport {
    id: string;
    title: string;
    weekOf: string | null;
    writtenAt?: string;
    summary: string;
    editorial: string;
    anomaly: string;
    silentPages: string;
    /** Technical appendices as Markdown, within the combined excerpt budget. */
    body: string;
    bodyTruncated: boolean;
    interpretation: string;
    interpretationTruncated: boolean;
}

export function mapReport(p: PageObjectResponse, body: string): NatasciaReport {
    const heading = /^(#{1,3})[ \t]+(?:\*\*)?Interpretation[^\r\n]*/im.exec(body);
    const afterHeading = heading ? body.slice(heading.index + heading[0].length) : "";
    const level = heading?.[1].length ?? 0;
    const nextSection = Array.from(afterHeading.matchAll(/^(#{1,3})[ \t]+([^\r\n]+)/gm))
        .find(([, marks, title]) => marks.length <= level &&
            !(marks.length === 3 && /^(?:\*\*)?(Readings|Where I would look first)(?:\*\*)?[ \t]*$/i.test(title)))?.index ?? -1;
    const interpretation = afterHeading.slice(0, nextSection < 0 ? undefined : nextSection).trim();
    const details = heading
        ? (body.slice(0, heading.index) + (nextSection < 0 ? "" : afterHeading.slice(nextSection))).trim()
        : body;
    const detailsLimit = Math.max(0, MAX_BODY_CHARS - interpretation.length);
    return {
        id: p.id,
        title: x.anyTitle(p.properties),
        weekOf: x.date(x.prop(p.properties, "Week Of")),
        writtenAt: p.created_time,
        summary: x.richText(x.prop(p.properties, "Summary")),
        editorial: x.richText(x.prop(p.properties, "Editorial")),
        anomaly: x.richText(x.prop(p.properties, "Anomaly")),
        silentPages: x.richText(x.prop(p.properties, "Silent Pages")),
        body: details.slice(0, detailsLimit),
        bodyTruncated: details.length > detailsLimit,
        interpretation: interpretation.slice(0, MAX_BODY_CHARS),
        interpretationTruncated: interpretation.length > MAX_BODY_CHARS,
    };
}

async function pageBody(pageId: string): Promise<string> {
    const lines: string[] = [];
    let cursor: string | undefined;
    do {
        const res = await notion.blocks.children.list({ block_id: pageId, start_cursor: cursor, page_size: 100 });
        for (const block of res.results) {
            if (!("type" in block)) continue;
            const line = blockToMarkdown(block as BlockObjectResponse);
            if (line !== null) lines.push(line);
        }
        cursor = res.next_cursor || undefined;
    } while (cursor);
    return lines.join("\n").trim();
}

async function readUncached(limit: number): Promise<NatasciaReport[]> {
    const res: QueryDatabaseResponse = await notion.databases.query({
        database_id: notionConfig.dbs.natasciaWeeklyReports(),
        sorts: [{ property: "Week Of", direction: "descending" }],
        page_size: limit,
    });
    const pages = res.results.filter((r): r is PageObjectResponse => "properties" in r);
    const out: NatasciaReport[] = [];
    for (const page of pages) out.push(mapReport(page, await pageBody(page.id)));
    return out;
}

/** The newest `limit` weekly readings, newest first. Throws if Notion refuses. */
export function getNatasciaReports(limit = 6): Promise<NatasciaReport[]> {
    return cached(`natascia:weekly:${limit}`, () => readUncached(limit), TTL_MS);
}
