import { SnapshotFreshness } from "../components/SnapshotFreshness";
import Link from "next/link";
import { Icon } from "../components/Ui";
import { getHouseState, type HouseState } from "../lib/house/state";
import { QUESTION_KINDS } from "../lib/house/families";

export const dynamic = "force-dynamic";

/**
 * Oggi (the Atrio): the first page, and the one that has to answer in five
 * seconds: what waits for me, what broke overnight, where is the week.
 *
 * Every number here comes from the house state (lib/house/state.ts), the
 * same read model the menu's counts and Il Cancello are built from. This
 * page ranks; it never recomputes, and it says each thing once.
 */

interface Call {
  href: string;
  title: string;
  fact: string;
  days?: number | null;
}

interface Fact {
  href: string;
  label: string;
  value: string;
  /** Needs a look. Said in words too, never by colour alone. */
  look?: boolean;
}

function fmtDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "short" }).format(d);
}

function fmtWhen(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  return new Intl.DateTimeFormat("it-IT", { weekday: "short", hour: "2-digit", minute: "2-digit" }).format(d);
}

function daysAgo(iso: string | null): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 86_400_000));
}

/* ── Deriving the page from the state ───────────────────────────────────── */

/** What else wants a look, ranked: breakage first, then staleness. The gate, the questions
 * and the night have their own places. */
function calls(s: HouseState): Call[] {
  const out: Call[] = [];
  const a = s.awaiting;
  if (a && a.impact > 0) {
    out.push({
      href: "/editorial#impact",
      title: `${a.impact} ${a.impact === 1 ? "verdetto d'impatto dovuto" : "verdetti d'impatto dovuti"}`,
      fact: "bisogni arrivati alla data di revisione senza un esito",
    });
  }
  if (s.runs.failed > 0) {
    out.push({
      href: "/casa-di-ernesto",
      title: `${s.runs.failed} run ${s.runs.failed === 1 ? "interattiva fallita" : "interattive fallite"}`,
      fact: "nella Casa di Ernesto",
    });
  }
  if (s.pif && s.pif.overdue > 0) {
    out.push({
      href: "/pif-tick?source=all&state=overdue",
      title: `${s.pif.overdue} ${s.pif.overdue === 1 ? "revisione PIF scaduta" : "revisioni PIF scadute"}`,
      fact: "la data della prossima revisione è passata",
    });
  }
  if (s.night && s.night.zeroOutputStreak >= 3) {
    out.push({
      href: "/casa-di-ernesto",
      title: `${s.night.zeroOutputStreak} turni di produzione di fila senza risultato`,
      fact: "la casa gira ma non produce",
      days: daysAgo(s.night.lastProductiveAt),
    });
  }
  if (s.snapshot && s.snapshot.ageDays !== null && s.snapshot.ageDays >= 15) {
    out.push({
      href: "/portineria",
      title: "I numeri sono fermi",
      fact: `l'ultima settimana letta è del ${fmtDate(s.snapshot.latestWeekOf)}`,
      days: s.snapshot.ageDays,
    });
  }
  return out;
}

/** The house in brief: one line each, quiet unless something is off. */
function facts(s: HouseState): Fact[] {
  const n = s.night, w = s.week, e = s.editorial, p = s.pif;
  const produced = daysAgo(n?.lastProductiveAt ?? null);
  return [
    {
      href: "/calendario",
      label: "Questa settimana",
      value: !w ? "il calendario non risponde"
        : w.total === 0 ? `nessuna uscita in calendario dal ${fmtDate(w.weekOf)}`
        : [
            `${w.published} pubblicate${w.target ? ` su ${w.target}` : ""}`,
            `${w.sealed} approvate o programmate`,
            `${w.review} da decidere`,
            w.blocked ? `${w.blocked} bloccate` : null,
            `${w.total - w.published - w.sealed - w.review - w.blocked} in preparazione`,
          ].filter(Boolean).join(", "),
      look: !w || w.total === 0,
    },
    {
      href: "/calendario?stato=programmati",
      label: "Programmati",
      value: "Consulta per mese",
    },
    {
      href: "/casa-di-ernesto",
      label: "Gli agenti, 24 ore",
      value: !n ? "il registro non risponde"
        : [
            n.runs === 0 ? "nessun lavoro" : `${n.runs === 1 ? "un lavoro" : `${n.runs} lavori`}`,
            s.runs.active > 0 ? `${s.runs.active} in corso` : null,
            produced === null ? "mai prodotto" : produced === 0 ? "prodotto oggi" : `ultima produzione ${produced === 1 ? "ieri" : `${produced} giorni fa`}`,
          ].filter(Boolean).join(", "),
      look: !n || n.runs === 0 || produced === null || produced >= 3,
    },
    {
      href: "/editorial",
      label: "Sito",
      value: !e ? "Sanity non risponde"
        : e.stale === 0 ? `${e.live} pagine vive, nessuna da rivedere`
        : `${e.stale} da rivedere su ${e.live} pagine vive${e.oldestStaleDays ? `, la più vecchia da ${e.oldestStaleDays} giorni` : ""}`,
      look: !e || e.stale > 0,
    },
    {
      href: "/pif-tick",
      label: "PIF Tick",
      value: !p ? "i criteri non rispondono"
        : [
            p.unlit === 0 ? "ogni badge sigillato" : `${p.unlit} badge senza sigillo`,
            p.nextReviewDate
              ? p.nextReviewInDays !== null && p.nextReviewInDays >= 0
                ? `prossima revisione fra ${p.nextReviewInDays} giorni`
                : `revisione del ${fmtDate(p.nextReviewDate)} passata`
              : null,
          ].filter(Boolean).join(", "),
      look: !p || p.unlit > 0,
    },
    ...(s.ambrogioPending
      ? [{ href: "/ambrogio", label: "Studio di Ambrogio", value: s.ambrogioPending === 1 ? "una proposta" : `${s.ambrogioPending} proposte` }]
      : []),
  ];
}

/* ── Page ───────────────────────────────────────────────────────────────── */

export default async function AtrioPage() {
  const state = await getHouseState();
  const a = state.awaiting;
  const others = calls(state);
  const brief = facts(state);
  const gate = a?.total ?? 0;
  const held = a?.held ?? 0;
  const gateBacklog = gate + held;
  const gateByKind = [
    a?.social ? `${a.social} social` : null,
    a?.desk ? `${a.desk} scrivania editoriale` : null,
    a?.website ? `${a.website} ${a.website === 1 ? "pagina" : "pagine"}` : null,
  ].filter(Boolean).join(" · ");
  const questions = a?.questions ?? 0;

  const night = state.night && state.night.attention > 0 ? state.night : null;
  const look = others.length + (night ? 1 : 0);

  const headline =
    a === null
      ? "Il Cancello non risponde"
      : gateBacklog + questions + look === 0
        ? "La casa è in ordine"
        : gateBacklog > 0
          ? gateBacklog === 1 ? "Un elemento al Cancello" : `${gateBacklog} elementi al Cancello`
          : questions > 0
            ? questions === 1 ? "Una questione aspetta una risposta" : `${questions} questioni aspettano una risposta`
            : look === 1 ? "C'è una cosa da guardare" : `Ci sono ${look} cose da guardare`;

  return (
    <div className="flex min-h-[100dvh] flex-col">
      <header className="px-10 pb-8 pt-9 max-sm:px-5 max-sm:pb-6 max-sm:pt-6">
        <h1 className="document-title text-[2.75rem] max-sm:text-[2rem]">{headline}</h1>
        <p className="mt-2 text-soft">
          Letto {fmtWhen(state.generatedAt)}
          <SnapshotFreshness value={state.readModel} />
        </p>
        {state.errors.length > 0 && (
          <p className="notice mt-4 w-fit">
            {state.errors.length === 1 ? "Una fonte non risponde" : `${state.errors.length} fonti non rispondono`}: i numeri che mancano sono detti qui sotto.
          </p>
        )}
      </header>

      <div className="grid flex-1 grid-cols-[1.35fr_1fr] max-lg:grid-cols-1">
        <section className={`relative flex min-h-64 flex-col items-start overflow-hidden px-10 py-9 max-sm:min-h-0 max-sm:px-5 max-sm:py-7 ${gate > 0 ? "field-sun" : "field-mint"}`} aria-labelledby="oggi-cancello">
          {gate > 0 && (
            <svg aria-hidden="true" className="pointer-events-none absolute bottom-0 right-0 h-56 w-56 max-sm:hidden" viewBox="0 0 160 160">
              <path d="M160 0v160H0A160 160 0 0 1 160 0Z" fill="var(--tangerine)" />
            </svg>
          )}
          <h2 id="oggi-cancello" className="document-title text-[2rem] max-sm:text-[1.75rem]">Il Cancello</h2>
          <p className="relative mb-6 mt-1 max-w-[40ch]">
            {!a ? "Non riesco a leggere che cosa ti aspetta."
              : gate === 0 ? "Niente aspetta una tua decisione."
              : gateByKind || "Da pubblicare, correggere o rimandare."}
            {held > 0 && <span className="mt-1 block">{gate} nel primo gruppo, {held} nella coda completa.</span>}
            {a?.oldestDays ? (
              <span className="mt-1 block">La scadenza editoriale più vecchia è passata da {a.oldestDays === 1 ? "un giorno" : `${a.oldestDays} giorni`}.</span>
            ) : null}
          </p>
          <Link href="/review" className={`relative mt-auto ${gate > 0 ? "act-primary" : "act-outline"}`}>
            {held > 0 ? `Apri i primi ${gate}` : "Apri Il Cancello"}
          </Link>
        </section>

        <section className={`flex min-h-64 flex-col items-start px-10 py-9 max-sm:min-h-0 max-sm:px-5 max-sm:py-7 ${questions > 0 ? "field-rose" : "field-mint"}`} aria-labelledby="oggi-questioni">
          <h2 id="oggi-questioni" className="document-title text-[2rem] max-sm:text-[1.75rem]">Le Questioni</h2>
          <p className="mb-6 mt-1">
            {!a ? "Non riesco a leggere la scrivania."
              : questions === 0 ? "Nessuna domanda in sospeso."
              : <>
                  <span className="block font-semibold">{questions} in attesa</span>
                  {QUESTION_KINDS.filter((k) => a.questionsByKind[k.type]).map((k) => `${k.label}: ${a.questionsByKind[k.type]}`).join(", ")}
                </>}
          </p>
          <Link href="/questioni" className="act-outline mt-auto">Apri Le Questioni</Link>
        </section>

        <section className="field-stone px-10 py-9 max-sm:px-5 max-sm:py-7" aria-labelledby="oggi-guardare">
          <h2 id="oggi-guardare" className="document-title mb-3 text-[1.75rem]">{look === 0 ? "Niente da guardare" : "Da guardare"}</h2>
          {look === 0 ? (
            <p className="text-soft">{state.night ? "Nessun lavoro è andato storto nelle ultime 24 ore e nessuna data è scaduta." : "Il registro dei lavori non risponde; per il resto nessuna data è scaduta."}</p>
          ) : (
            <ul>
              {/* What broke, with the house's own line on it. */}
              {night && (
                <li id="stanotte" className="border-t border-line">
                  <details>
                    <summary className="flex min-h-16 cursor-pointer items-center py-3 font-semibold">
                      <span>{night.attention === 1 ? "Un lavoro degli agenti da guardare" : `${night.attention} lavori degli agenti da guardare`}, ultime 24 ore</span>
                    </summary>
                    <ul className="space-y-3 pb-4 pl-6">
                      {night.failed.map((f) => (
                        <li key={f.id}>
                          <p className="font-semibold">{f.job ?? "Lavoro senza nome"} <span className="font-normal text-soft">{f.status}, {fmtWhen(f.startedAt)}</span></p>
                          {f.summary && <p className="text-soft">{f.summary}</p>}
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              )}
              {others.map((c, i) => (
                <li key={`${c.href}-${i}`} className="border-t border-line">
                  <Link href={c.href} className="group flex min-h-16 items-center gap-4 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold group-hover:underline">{c.title}</span>
                      {(c.fact || c.days) && (
                        <span className="block text-soft">{[c.fact, c.days ? `da ${c.days === 1 ? "un giorno" : `${c.days} giorni`}` : null].filter(Boolean).join(", ")}</span>
                      )}
                    </span>
                    <Icon name="arrow" size={20} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="px-10 py-9 max-sm:px-5 max-sm:py-7" aria-labelledby="oggi-casa">
          <h2 id="oggi-casa" className="document-title mb-3 text-[1.75rem]">La casa in breve</h2>
          <ul>
            {brief.map((f) => (
              <li key={f.label} className="border-t border-line">
                <Link href={f.href} className="group block py-3">
                  <span className="block font-semibold group-hover:underline">{f.label}</span>
                  <span className={`flex items-start gap-2 ${f.look ? "text-alarm" : "text-soft"}`}>
                    {f.look && <Icon name="alert" size={20} className="mt-0.5" />}
                    <span>{f.look && <span className="sr-only">Da guardare: </span>}{f.value}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
