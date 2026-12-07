import Link from "next/link";
import { CalendarMonth } from "../../components/CalendarMonth";
import { Icon, PageHead } from "../../components/Ui";
import { loadCancelloStateWithin } from "../../lib/cancello/state";
import { getContentCalendar } from "../../lib/notion/editorial";
import { settle } from "../../lib/settle";
import { buildMonth, monthKey } from "../../lib/social/calendar-month";

export const dynamic = "force-dynamic";

/** Il calendario: what goes out on which day, and what state it is in. Read only. */
export default async function CalendarioPage({ searchParams }: { searchParams: Promise<{ m?: string | string[]; stato?: string | string[] }> }) {
  const { m, stato } = await searchParams;
  const scheduledOnly = stato === "programmati";
  const now = new Date();
  const [calendar, cancello] = await Promise.all([
    settle(getContentCalendar),
    // Only decides where a post opens: never worth holding the month for.
    settle(() => loadCancelloStateWithin(3_000)),
  ]);
  const key = monthKey(typeof m === "string" ? m : undefined, now);
  const atGate = new Set((cancello.data?.calendar ?? []).map((r) => r.rowId));
  const rows = calendar.data ?? [];
  const month = buildMonth(scheduledOnly ? rows.filter((row) => row.status === "Scheduled") : rows, key, atGate, now);
  const monthHref = (monthKey: string) => `/calendario?m=${monthKey}${scheduledOnly ? "&stato=programmati" : ""}`;
  const thisMonth = monthKey(undefined, now);
  return (
    <>
      <PageHead
        title={<span className="inline-block first-letter:uppercase">{month.label}</span>}
        lead={!calendar.data ? undefined : month.total === 0 ? (scheduledOnly ? "Nessun post programmato in questo mese." : "Niente in calendario.") : month.total === 1 ? "Un'uscita in calendario." : `${month.total} uscite in calendario.`}
        action={
          <nav className="flex flex-wrap gap-2" aria-label="Mese">
            <Link className="act-quiet" href={monthHref(month.previous)}><Icon name="arrow" size={20} className="rotate-180" /><span className="sr-only">Mese precedente</span></Link>
            {key !== thisMonth && <Link className="act-quiet" href={monthHref(thisMonth)}>Questo mese</Link>}
            <Link className="act-quiet" href={monthHref(month.next)}><Icon name="arrow" size={20} /><span className="sr-only">Mese successivo</span></Link>
          </nav>
        }
      />
      {calendar.data
        ? <>
            <nav className="flex flex-wrap gap-2 px-10 pb-5 max-sm:px-5" aria-label="Stato nel calendario">
              <Link href={`/calendario?m=${key}`} className={scheduledOnly ? "act-outline" : "act-primary"} aria-current={scheduledOnly ? undefined : "page"}>Tutte le uscite</Link>
              <Link href={`/calendario?m=${key}&stato=programmati`} className={scheduledOnly ? "act-primary" : "act-outline"} aria-current={scheduledOnly ? "page" : undefined}>Programmati</Link>
            </nav>
            <CalendarMonth month={month} />
          </>
        : <p className="notice mx-10 w-fit max-sm:mx-5" role="alert">Il calendario non risponde. Ricarica la pagina tra poco.</p>}
    </>
  );
}
