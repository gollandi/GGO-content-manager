import Link from "next/link";
import { getDraftDelta } from "../../../lib/views";
import type { DraftDeltaRow } from "../../../lib/views/types";
import { computeDocDelta, type FieldDelta } from "../../../lib/delta/doc-delta";
import { diffText } from "../../../lib/delta/word-diff";
import { settle } from "../../../lib/settle";
import { PageHead } from "../../../components/Ui";

/**
 * The Daria register — pre/post over every pending draft in gxyjgvr0.
 *
 * Pre is the published document, post is the draft awaiting JJ's verdict.
 * Reading only: the decision itself stays in Sanity Studio / Il Cancello,
 * never here (site publish is a JJ-only gate).
 */
export const dynamic = "force-dynamic";

/** Fields short enough to read side by side; prose gets the inline diff. */
const SIDE_BY_SIDE_MAX = 220;

function DiffProse({ pre, post }: { pre: string; post: string }) {
    return (
        <p className="whitespace-pre-wrap leading-relaxed">
            {diffText(pre, post).map((seg, i) =>
                seg.kind === "same" ? (
                    <span key={i}>{seg.text}</span>
                ) : seg.kind === "del" ? (
                    <del key={i} className="text-alarm line-through decoration-[1.5px]">
                        {seg.text}
                    </del>
                ) : (
                    <ins
                        key={i}
                        className="underline decoration-leaf decoration-2 underline-offset-2"
                        style={{ background: "var(--mint-field)" }}
                    >
                        {seg.text}
                    </ins>
                )
            )}
        </p>
    );
}

function FieldRow({ delta }: { delta: FieldDelta }) {
    const sideBySide =
        delta.kind === "changed" &&
        Math.max(delta.pre.length, delta.post.length) <= SIDE_BY_SIDE_MAX;
    return (
        <div className="border-t border-line py-3">
            <div className="mb-1.5 flex items-baseline gap-2">
                <span className="font-bold">{delta.field}</span>
                {delta.kind !== "changed" && (
                    <span className="text-soft">
                        {delta.kind === "added" ? "aggiunto dalla bozza" : "tolto dalla bozza"}
                    </span>
                )}
            </div>
            {sideBySide ? (
                <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
                    <div>
                        <span className="text-soft">prima</span>
                        <p className="mt-1 whitespace-pre-wrap leading-relaxed text-soft">
                            {delta.pre}
                        </p>
                    </div>
                    <div>
                        <span className="text-soft">dopo</span>
                        <p className="mt-1 whitespace-pre-wrap leading-relaxed">{delta.post}</p>
                    </div>
                </div>
            ) : (
                <DiffProse pre={delta.pre} post={delta.post} />
            )}
        </div>
    );
}

function DraftEntry({ row }: { row: DraftDeltaRow }) {
    const { publishedDoc, ...draft } = row;
    const deltas = computeDocDelta(draft, publishedDoc);
    const title =
        (typeof row.title === "string" && row.title) ||
        (typeof publishedDoc?.title === "string" && (publishedDoc.title as string)) ||
        "(senza titolo)";
    const slug = row.slug?.current ?? null;
    return (
        <section className="mb-10 border-t border-line pt-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <div className="flex flex-wrap items-baseline gap-x-3">
                    <h2 className="text-[1.25rem] font-bold">{title}</h2>
                    <span className="font-semibold">
                        {publishedDoc ? "bozza sopra il pubblicato" : "documento nuovo"}
                    </span>
                </div>
                <span className="text-soft">
                    {row._type}
                    {slug ? ` · /${slug}` : ""} · {row._updatedAt.slice(0, 16).replace("T", " ")}
                </span>
            </div>
            {deltas.length === 0 ? (
                <p className="mt-3 text-soft">
                    La bozza coincide con il documento pubblicato: niente da confrontare.
                </p>
            ) : (
                <div className="mt-3">{deltas.map((d) => <FieldRow key={d.field} delta={d} />)}</div>
            )}
        </section>
    );
}

export default async function DariaPage() {
    const drafts = await settle(getDraftDelta);
    const rows = drafts.data ?? [];

    return (
        <div className="pb-12">
            <PageHead
                title="Prima e dopo"
                lead={
                    <>
                        Ogni bozza in attesa a confronto con la pagina pubblicata:{" "}
                        <del className="text-alarm line-through">tolto</del> ·{" "}
                        <ins className="underline decoration-leaf decoration-2" style={{ background: "var(--mint-field)" }}>
                            aggiunto
                        </ins>
                        . La decisione resta tua, in Studio o a Il Cancello.
                    </>
                }
                action={<Link href="/editorial" className="act-outline">Torna a Editorial</Link>}
            />
            <div className="px-10 max-sm:px-5">
                {drafts.error ? (
                    <div className="notice" role="alert">
                        Non disponibile: {drafts.error}
                    </div>
                ) : rows.length === 0 ? (
                    <p className="text-soft">
                        Nessuna bozza in attesa: la scrivania di Daria è sgombra.
                    </p>
                ) : (
                    rows.map((row) => <DraftEntry key={row._id} row={row} />)
                )}
            </div>
        </div>
    );
}
