import Link from "next/link";
import { getPifGgomed, getPifCompass } from "../../lib/views";
import { normaliseGgomed, normaliseCompass, type PifRow } from "../../lib/pif/normalise";
import { settle } from "../../lib/settle";
import { Icon, PageHead } from "../../components/Ui";

/**
 * Module 2 — PIF Tick. Every criterion, per asset, across BOTH Sanity
 * projects, in one ruled register. Live GROQ — no mirror. Server component.
 *
 * A criterion met is a tick, a criterion failed is a cross (the shape says it,
 * colour only helps), and the badge is a check when lit, a clock while unlit.
 */
export const dynamic = "force-dynamic";

const CRITERIA: { key: keyof PifRow["criteria"]; label: string }[] = [
    { key: "evidenceBased", label: "Evidence" },
    { key: "readability", label: "Readability" },
    { key: "inclusivity", label: "Inclusivity" },
    { key: "expertPeerReview", label: "Peer review" },
    { key: "transparency", label: "Transparency" },
];

function Tick({ value }: { value: boolean | null }) {
    if (value === null) {
        return <span className="text-soft" title="Not applicable / not assessed">—</span>;
    }
    return value ? (
        <span className="font-bold text-leaf" title="Ticked">✓</span>
    ) : (
        <span className="font-bold text-alarm" title="Not ticked">✗</span>
    );
}

function FilterLink({ href, label, active }: { href: string; label: string; active: boolean }) {
    return (
        <Link
            href={href}
            className={
                active
                    ? "inline-flex min-h-11 items-center border-b-[3px] border-ink px-3 font-bold"
                    : "inline-flex min-h-11 items-center border-b-[3px] border-transparent px-3 font-semibold text-soft hover:text-ink"
            }
        >
            {label}
        </Link>
    );
}

export default async function PifTickPage({
    searchParams,
}: {
    searchParams: Promise<{ source?: string; state?: string }>;
}) {
    const { source = "all", state = "all" } = await searchParams;

    const [ggomed, compass] = await Promise.all([
        settle(getPifGgomed),
        settle(getPifCompass),
    ]);

    const rows: PifRow[] = [
        ...(ggomed.data ? normaliseGgomed(ggomed.data) : []),
        ...(compass.data ? normaliseCompass(compass.data) : []),
    ];

    const filtered = rows
        .filter((r) => source === "all" || r.source === source)
        .filter((r) => {
            switch (state) {
                case "badge-lit": return r.badgeLit;
                case "unlit": return !r.badgeLit;
                case "overdue": return r.overdue;
                case "gaps": return !r.allTicked;
                default: return true;
            }
        });

    const lit = rows.filter((r) => r.badgeLit).length;
    const overdue = rows.filter((r) => r.overdue).length;

    const filterHref = (s: string, st: string) => `/pif-tick?source=${s}&state=${st}`;

    return (
        <div className="pb-12">
            <PageHead
                title={rows.length === 0
                    ? "Il registro dei criteri"
                    : lit === rows.length
                        ? "Ogni badge è sigillato"
                        : `${rows.length - lit} badge senza sigillo`}
                lead={<>
                    Ogni criterio, per asset, sui due progetti Sanity — <strong className="text-ink">gxyjgvr0</strong> e{" "}
                    <strong className="text-ink">m05ykm6e</strong> — letti vivi via GROQ, senza specchio Notion.
                </>}
            />

            <div className="px-10 max-sm:px-5">
                {/* The running totals. */}
                <div className="mb-6 flex flex-wrap items-baseline gap-x-8 gap-y-2">
                    {[
                        { label: "asset tracciati", value: rows.length, tone: "text-ink" },
                        { label: "badge sigillati", value: lit, tone: "text-leaf" },
                        { label: "senza sigillo", value: rows.length - lit, tone: "text-ink" },
                        { label: "review scadute", value: overdue, tone: overdue > 0 ? "text-alarm" : "text-soft" },
                    ].map((s) => (
                        <div key={s.label} className="flex items-baseline gap-2">
                            <span className={`tabular text-[1.75rem] font-bold ${s.tone}`}>{s.value}</span>
                            <span className="text-soft">{s.label}</span>
                        </div>
                    ))}
                </div>

                {(ggomed.error || compass.error) && (
                    <div className="notice mb-5" role="alert">
                        {ggomed.error && <p><strong>GGOMed view failed:</strong> {ggomed.error}</p>}
                        {compass.error && <p><strong>Compass view failed:</strong> {compass.error}</p>}
                        <p className="mt-1">Check SANITY_VIEWER_TOKEN / SANITY_M05_VIEWER_TOKEN in .env.local (see .env.example).</p>
                    </div>
                )}

                {/* Filters. */}
                <div className="mb-5 flex flex-wrap items-center gap-x-1 gap-y-2 border-b border-line">
                    <span className="mr-2 font-semibold text-soft">Fonte</span>
                    {["all", "ggomed", "compass"].map((s) => (
                        <FilterLink key={s} href={filterHref(s, state)} label={s === "all" ? "Tutte" : s === "ggomed" ? "Sito GGOMed" : "Compass"} active={source === s} />
                    ))}
                    <span className="ml-6 mr-2 font-semibold text-soft">Stato</span>
                    {[
                        ["all", "Tutti"],
                        ["badge-lit", "Sigillati"],
                        ["unlit", "Senza sigillo"],
                        ["gaps", "Criteri mancanti"],
                        ["overdue", "Scaduti"],
                    ].map(([st, label]) => (
                        <FilterLink key={st} href={filterHref(source, st)} label={label} active={state === st} />
                    ))}
                </div>

                {/* The ruled register of criteria. */}
                <div className="overflow-x-auto" role="region" aria-label="Tabella, scorre di lato" tabIndex={0}>
                    <table className="w-full min-w-[56rem]" style={{ fontVariantNumeric: "tabular-nums lining-nums" }}>
                        <thead>
                            <tr className="text-left text-soft">
                                <th className="px-4 py-2.5 font-semibold">Asset</th>
                                <th className="px-4 py-2.5 font-semibold">Fonte</th>
                                {CRITERIA.map((c) => (
                                    <th key={c.key} className="whitespace-nowrap px-3 py-2.5 text-center font-semibold">{c.label}</th>
                                ))}
                                <th className="px-4 py-2.5 text-center font-semibold">Sigillo</th>
                                <th className="px-4 py-2.5 font-semibold">Reviewer</th>
                                <th className="whitespace-nowrap px-4 py-2.5 font-semibold">Prossima review</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filtered.map((r) => (
                                <tr key={`${r.source}:${r.id}`} className="border-t border-line">
                                    <td className="px-4 py-2.5">
                                        <div className="font-medium">{r.title}</div>
                                        <div className="mt-0.5 text-soft">{r.docType}{r.pathname ? ` · ${r.pathname}` : ""}</div>
                                    </td>
                                    <td className="px-4 py-2.5 font-semibold">
                                        {r.source === "ggomed" ? "GGOMed" : "Compass"}
                                    </td>
                                    {CRITERIA.map((c) => (
                                        <td key={c.key} className="px-3 py-2.5 text-center"><Tick value={r.criteria[c.key]} /></td>
                                    ))}
                                    <td className="px-4 py-2.5 text-center">
                                        <span title={r.badgeLit ? "Badge lit" : "Badge unlit"} className={`inline-flex ${r.badgeLit ? "text-leaf" : "text-soft"}`}>
                                            <Icon name={r.badgeLit ? "check" : "clock"} size={22} />
                                        </span>
                                    </td>
                                    <td className="px-4 py-2.5 text-soft">{r.reviewerName ?? "—"}</td>
                                    <td className={`whitespace-nowrap px-4 py-2.5 ${r.overdue ? "font-semibold text-alarm" : "text-soft"}`}>
                                        {r.nextReviewDate ?? "—"}{r.overdue ? " · scaduta" : ""}
                                    </td>
                                </tr>
                            ))}
                            {filtered.length === 0 && (
                                <tr>
                                    <td colSpan={10} className="px-4 py-10 text-center text-soft">
                                        Nessuna riga per il filtro corrente
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>

                <p className="mt-4 max-w-[44rem] leading-relaxed text-soft">
                    Transparency vale solo per GGOMed (nessun check equivalente su m05ykm6e). Il peer
                    review GGOMed deriva dal clinico nominato. Stato badge: memorizzato
                    (GGOMed, riconciliato da Studio) / predicato calcolato (Compass).
                </p>
            </div>
        </div>
    );
}
