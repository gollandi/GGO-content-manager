import Link from "next/link";
import {
    getAmbrogioAudits,
    getAmbrogioProposals,
} from "../../lib/notion/editorial";
import { settle } from "../../lib/settle";
import { PageHead } from "../../components/Ui";

/**
 * Module 4 — Lo Studio di Ambrogio (spec §3). READ-ONLY oversight tower:
 * Audits, Proposals and the Agents Activity Log (the observability spine).
 *
 * Independence by construction: the ambrogio-il-maggiordomo SKILL is the
 * sole writer of the two Ambrogio DBs. This page — and this whole app —
 * holds no write path to them (asserted by __tests__/ambrogio-no-write).
 */
export const dynamic = "force-dynamic";

/** Raw Notion values stay as they are; only the words shown are Italian. */
const DECISION_LABEL: Record<string, string> = {
    Approved: "Approvata",
    Implemented: "Realizzata",
    Rejected: "Rifiutata",
    Pending: "In attesa",
};
const SEVERITY_LABEL: Record<string, string> = { High: "Gravità alta", Medium: "Gravità media", Low: "Gravità bassa" };
const decisionClass = (d: string | null) =>
    d === "Approved" || d === "Implemented" ? "text-leaf"
    : d === "Rejected" ? "text-alarm"
    : d === "Pending" ? "field-sun px-2 py-0.5"
    : "text-soft";

export default async function AmbrogioPage() {
    const [audits, proposals] = await Promise.all([
        settle(getAmbrogioAudits),
        settle(getAmbrogioProposals),
    ]);
    const pendingProposals = (proposals.data ?? []).filter((p) => p.decision === "Pending").length;

    return (
        <div className="pb-12">
            <PageHead
                title="Lo Studio di Ambrogio"
                lead="Supervisione, sola lettura. Ambrogio scrive i suoi registri; la Shell li legge soltanto. Le decisioni restano su Notion, con JJ."
            />
            <div className="px-10 max-sm:px-5">
            {(audits.error || proposals.error) && (
                <div className="notice mb-6" role="alert">
                    {audits.error && <p><strong>Audit:</strong> {audits.error}</p>}
                    {proposals.error && <p><strong>Proposte:</strong> {proposals.error}</p>}
                    <p className="mt-1">Imposta gli id dei DB di Ambrogio e dell&apos;Activity Log in .env.local (vedi .env.example).</p>
                </div>
            )}

            <div className="mb-8 flex flex-wrap items-baseline gap-x-8 gap-y-2">
                {[
                    { label: "Audit", value: audits.data?.length ?? "—" },
                    { label: "Proposte", value: proposals.data?.length ?? "—" },
                    { label: "Decisioni in attesa", value: pendingProposals },
                ].map((s) => (
                    <div key={s.label} className="flex items-baseline gap-2">
                        <div className="tabular text-[1.75rem] font-bold">{s.value}</div>
                        <div className="text-soft">{s.label}</div>
                    </div>
                ))}
            </div>

            <div className="mb-8 grid grid-cols-2 gap-x-10 gap-y-8 max-lg:grid-cols-1">
                <section>
                    <h2 className="mb-2 text-[1.25rem] font-bold">Proposte</h2>
                    <ul className="divide-y divide-line border-t border-line">
                        {(proposals.data ?? []).slice(0, 20).map((p) => (
                            <li key={p.id} className="py-3">
                                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                                    <div className="font-medium">{p.proposal || "(senza titolo)"}</div>
                                    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 font-semibold">
                                        {p.severity && <span className={p.severity === "High" ? "text-alarm" : "text-soft"}>{SEVERITY_LABEL[p.severity] ?? p.severity}</span>}
                                        <span className={decisionClass(p.decision)}>{p.decision ? (DECISION_LABEL[p.decision] ?? p.decision) : "—"}</span>
                                        {p.applied && <span className="text-leaf">Applicata</span>}
                                    </div>
                                </div>
                                <div className="mt-0.5 text-soft">
                                    {[p.type, p.estimatedComplexity, p.createdAt?.slice(0, 10)].filter(Boolean).join(" · ")}
                                </div>
                                {p.motivation && <p className="mt-1 line-clamp-2 text-soft">{p.motivation}</p>}
                            </li>
                        ))}
                        {(proposals.data ?? []).length === 0 && !proposals.error && (
                            <li className="py-6 text-soft">Nessuna proposta.</li>
                        )}
                    </ul>
                </section>

                <section>
                    <h2 className="mb-2 text-[1.25rem] font-bold">Audit</h2>
                    <ul className="divide-y divide-line border-t border-line">
                        {(audits.data ?? []).slice(0, 12).map((a) => (
                            <li key={a.id} className="py-3">
                                <div className="font-medium">{a.title || "(senza titolo)"}</div>
                                <div className="mt-0.5 text-soft">
                                    {Object.entries(a.fields).slice(0, 4).map(([k, v]) => `${k}: ${v}`).join(" · ") || "—"}
                                </div>
                            </li>
                        ))}
                        {(audits.data ?? []).length === 0 && !audits.error && (
                            <li className="py-6 text-soft">Nessun audit.</li>
                        )}
                    </ul>
                </section>
            </div>

            {/* The agents' activity is read in their own room — the study only
                keeps Ambrogio's registers, which no one else writes. */}
            <p className="border-t border-line pt-3 text-soft">
                Quel che gli agenti hanno fatto si legge da{" "}
                <Link href="/casa-di-ernesto#attivita" className="font-semibold text-ink underline">
                    Gli agenti
                </Link>
                .
            </p>
            </div>
        </div>
    );
}
