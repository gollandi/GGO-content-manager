import Link from "next/link";
import { getEditorialContent, getDraftDelta } from "../../lib/views";
import {
    getTopicPool,
    getPublishQueue,
    getNewsletterItems,
    getContentNeeds,
} from "../../lib/notion/editorial";
import { settle, type Settled } from "../../lib/settle";
import { PageHead } from "../../components/Ui";
import ArticleActions from "../../components/ArticleActions";
import { loadPatches } from "../../lib/cancello/patches";
import NeedIntakeForm from "../../components/NeedIntakeForm";
import ImpactReviewCard from "../../components/ImpactReviewCard";

/**
 * Module 1 — Editorial views (spec §3). One surface over the two truths:
 * the GGOMed site read LIVE via GROQ, and the editorial workflow state
 * read from Notion (Calendar, Topic Pool, Desk, Publish Queue, Newsletter,
 * Content Needs). Aggregated filters cut across all sections.
 */
export const dynamic = "force-dynamic";

function Section({ title, note, error, children }: {
    title: string;
    note?: string;
    error?: string | null;
    children?: React.ReactNode;
}) {
    return (
        <section className="mb-10 border-t border-line pt-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <h2 className="text-[1.25rem] font-bold">{title}</h2>
                {note && <span className="text-soft">{note}</span>}
            </div>
            <div className="mt-3">
                {error ? (
                    <div className="notice" role="alert">
                        Non disponibile: {error}. Imposta l&apos;id del DB in .env.local (vedi .env.example).
                    </div>
                ) : (
                    children
                )}
            </div>
        </section>
    );
}

/** A raw status from Notion, shown as it is; only a failure is coloured, and it is also a word. */
function StatusText({ value, alarm = false, good = false }: { value: string; alarm?: boolean; good?: boolean }) {
    return <span className={`font-semibold ${alarm ? "text-alarm" : good ? "text-leaf" : "text-soft"}`}>{value}</span>;
}

const matches = (q: string, ...fields: (string | null | undefined)[]) =>
    !q || fields.some((f) => f?.toLowerCase().includes(q));

export default async function EditorialPage({
    searchParams,
}: {
    searchParams: Promise<{ q?: string; due?: string }>;
}) {
    const { q: rawQ = "", due = "" } = await searchParams;
    const q = rawQ.toLowerCase();

    const [site, topics, queue, newsletter, needs, dariaDrafts] =
        await Promise.all([
            settle(getEditorialContent),
            settle(getTopicPool),
            settle(getPublishQueue),
            settle(getNewsletterItems),
            settle(getContentNeeds),
            settle(getDraftDelta),
        ]);

    // Prepared patches on the house's disk, keyed by Sanity doc id: the table
    // shows which pages already have reviewed work waiting at the gate.
    const patchDocIds = new Set(loadPatches().map((p) => p.sanityDocId));

    const today = new Date().toISOString().slice(0, 10);
    const reviewDue = (d: string | null) => !!d && d <= today;

    const siteRows = (site.data ?? [])
        .filter((r) => matches(q, r.title, r.slug, r.category))
        .filter((r) => (due === "review" ? reviewDue(r.lastReviewed) === false && r.lastReviewed !== null : true));

    const topicRows = (topics.data ?? []).filter((r) => matches(q, r.title, r.cluster, r.status));
    const queueRows = (queue.data ?? []).filter((r) => matches(q, r.title, r.platform ?? undefined, r.format ?? undefined));
    const newsRows = (newsletter.data ?? []).filter((r) => matches(q, r.title, r.status));
    const needRows = (needs.data ?? []).filter((r) => matches(q, r.need, r.source, r.actionStatus));
    // Impact loop: verdicts due = success defined, review date reached, no verdict yet
    const impactDue = (needs.data ?? []).filter(
        (r) =>
            r.successDefinition &&
            r.impactReviewDate &&
            r.impactReviewDate <= today &&
            (!r.impactOutcome || r.impactOutcome === "Pending")
    );

    const counts = {
        site: site.data?.length ?? 0,
        pifLit: site.data?.filter((r) => r.showPifTick).length ?? 0,
        topicsNew: topics.data?.filter((r) => r.status === "New").length ?? 0,
        needsOpen: needs.data?.filter((r) => r.actionStatus !== "Done").length ?? 0,
    };

    return (
        <div className="pb-12">
            <PageHead
                title="Editorial"
                lead="Il sito è letto dal vivo da Sanity (GROQ, senza specchio); lo stato del flusso, dal vivo da Notion. Un solo filtro taglia ogni sezione."
            />
            <div className="px-10 max-sm:px-5">
            {/* Aggregated stat strip */}
            <div className="mb-6 flex flex-wrap items-baseline gap-x-8 gap-y-2">
                {[
                    { label: "Pagine del sito", value: counts.site },
                    { label: "Badge PIF acceso", value: counts.pifLit },
                    { label: "Topic nuovi", value: counts.topicsNew },
                    { label: "Need aperti", value: counts.needsOpen },
                ].map((s) => (
                    <div key={s.label} className="flex items-baseline gap-2">
                        <span className="tabular text-[1.5rem] font-bold">{s.value}</span>
                        <span className="text-soft">{s.label}</span>
                    </div>
                ))}
                <Link href="/editorial/daria" className="act-text" title="Il lavoro di Daria, prima e dopo a confronto">
                    <span className="tabular text-[1.5rem] font-bold">
                        {dariaDrafts.data?.length ?? 0}
                    </span>
                    Daria, prima e dopo
                </Link>
            </div>

            {/* Cross-source filter */}
            <form method="GET" className="mb-8 flex flex-wrap items-end gap-3">
                <div className="min-w-[16rem] flex-1">
                    <label htmlFor="editorial-q" className="label">Filtra tutto</label>
                    <input
                        id="editorial-q"
                        type="text"
                        name="q"
                        defaultValue={rawQ}
                        placeholder="Titolo, cluster, stato, piattaforma…"
                        className="field mt-1.5"
                    />
                </div>
                <button type="submit" className="act-outline">
                    Filtra
                </button>
                {rawQ && (
                    <Link href="/editorial" className="act-text">Pulisci</Link>
                )}
            </form>

            <Section title="Contenuti del sito (GROQ dal vivo)" note={`${siteRows.length} su ${counts.site} · gxyjgvr0/production`} error={site.error}>
                <div className="overflow-x-auto" role="region" aria-label="Tabella, scorre di lato" tabIndex={0}>
                    <table className="w-full min-w-[44rem]">
                        <thead>
                            <tr className="text-left text-soft">
                                <th className="px-3 py-2 font-semibold">Titolo</th>
                                <th className="px-3 py-2 font-semibold">Tipo</th>
                                <th className="px-3 py-2 font-semibold">Categoria</th>
                                <th className="whitespace-nowrap px-3 py-2 font-semibold">Ultima revisione</th>
                                <th className="px-3 py-2 text-center font-semibold">PIF</th>
                                <th className="whitespace-nowrap px-3 py-2 font-semibold">Aggiornata</th>
                                <th className="px-3 py-2 text-right font-semibold">Lavori</th>
                            </tr>
                        </thead>
                        <tbody>
                            {siteRows.slice(0, 100).map((r) => (
                                <tr key={r._id} className="border-t border-line">
                                    <td className="px-3 py-2">
                                        <div className="font-medium">{r.title ?? "(senza titolo)"}</div>
                                        <div className="text-soft">{r.pathname}</div>
                                    </td>
                                    <td className="px-3 py-2 text-soft">{r._type}</td>
                                    <td className="px-3 py-2 text-soft">{r.category ?? "—"}</td>
                                    <td className="whitespace-nowrap px-3 py-2 text-soft">{r.lastReviewed ?? "—"}</td>
                                    <td className="px-3 py-2 text-center">{r.showPifTick ? "sì" : "no"}</td>
                                    <td className="whitespace-nowrap px-3 py-2 text-soft">{r._updatedAt.slice(0, 10)}</td>
                                    <td className="px-3 py-2 text-right align-top">
                                        <ArticleActions
                                            title={r.title ?? "(senza titolo)"}
                                            pathname={r.pathname ?? null}
                                            patchReady={patchDocIds.has(r._id)}
                                        />
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    {siteRows.length > 100 && <p className="mt-2 text-soft">Ne mostro 100: restringi il filtro.</p>}
                </div>
            </Section>

            <div className="grid grid-cols-2 gap-x-10 max-lg:grid-cols-1">
                <Section title="Topic Pool" note={`${topicRows.length} righe`} error={topics.error}>
                    <ul className="divide-y divide-line">
                        {topicRows.slice(0, 25).map((r) => {
                            const brief = [
                                `Scrivi la pagina GGOMed per il topic: "${r.title}".`,
                                r.cluster ? `Cluster: ${r.cluster}.` : "",
                                r.angle ? `Angolo editoriale: ${r.angle}` : "",
                                r.sourceUrl ? `Fonte di partenza: ${r.sourceUrl}` : "",
                                r.seoPriority ? `Priorità SEO: ${r.seoPriority}.` : "",
                                "Pubblico UK, voce JJ.",
                            ].filter(Boolean).join("\n");
                            return (
                                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                                    <div className="min-w-0">
                                        <div className="font-medium">{r.title || "(senza titolo)"}</div>
                                        <div className="text-soft">{[r.cluster, r.urgency, r.seoPriority].filter(Boolean).join(" · ") || "—"}</div>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-2">
                                        {r.status && <StatusText value={r.status} />}
                                        <a
                                            href={`/casa-di-ernesto?brief=${encodeURIComponent(brief)}`}
                                            className="act-text whitespace-nowrap"
                                        >
                                            Scrivi con Ernesto
                                        </a>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </Section>

                <Section title="Publish Queue e social" note={`${queueRows.length} righe`} error={queue.error}>
                    <ul className="divide-y divide-line">
                        {queueRows.slice(0, 25).map((r) => (
                            <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                                <div>
                                    <div className="font-medium">{r.title || r.captionSnippet.slice(0, 60) || "(senza titolo)"}</div>
                                    <div className="text-soft">{[r.platform, r.format, r.publishedAt?.slice(0, 10)].filter(Boolean).join(" · ") || "—"}</div>
                                </div>
                                {r.status && <StatusText value={r.status} alarm={r.status === "Failed"} />}
                            </li>
                        ))}
                    </ul>
                </Section>

                <Section title="Newsletter" note={`${newsRows.length} righe`} error={newsletter.error}>
                    <ul className="divide-y divide-line">
                        {newsRows.slice(0, 25).map((r) => (
                            <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                                <div className="font-medium">{r.title || "(senza titolo)"}</div>
                                {r.status && <StatusText value={r.status} good={r.status === "Ready"} />}
                            </li>
                        ))}
                    </ul>
                </Section>

                <Section
                    title="Verifiche d'impatto dovute"
                    note={`${impactDue.length} verdetti da dare (PIF: misurare l'impatto)`}
                    error={needs.error}
                >
                    {impactDue.length === 0 ? (
                        <p className="text-soft">Nessuna verifica dovuta. I need con una definizione di successo compaiono qui alla data di verifica.</p>
                    ) : (
                        <ul className="divide-y divide-line">
                            {impactDue.slice(0, 15).map((r) => (
                                <ImpactReviewCard
                                    key={r.id}
                                    id={r.id}
                                    need={r.need}
                                    successDefinition={r.successDefinition}
                                    reviewDate={r.impactReviewDate}
                                />
                            ))}
                        </ul>
                    )}
                </Section>

                <Section title="Content Needs" note={`${needRows.length} righe`} error={needs.error}>
                    <NeedIntakeForm />
                    <ul className="divide-y divide-line">
                        {needRows.slice(0, 25).map((r) => (
                            <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                                <div>
                                    <div className="font-medium">{r.need || "(senza titolo)"}</div>
                                    <div className="text-soft">{r.source ?? "—"}</div>
                                </div>
                                {r.actionStatus && (
                                    <StatusText
                                        value={r.actionStatus}
                                        good={r.actionStatus === "Done"}
                                        alarm={r.actionStatus === "Blocked"}
                                    />
                                )}
                            </li>
                        ))}
                    </ul>
                </Section>
            </div>
            </div>
        </div>
    );
}
