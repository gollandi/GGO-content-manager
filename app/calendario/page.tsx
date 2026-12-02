import Link from "next/link";
import { CalendarMonth } from "../../components/CalendarMonth";
import { Icon, PageHead } from "../../components/Ui";
import { loadCancelloStateWithin } from "../../lib/cancello/state";
import { getContentCalendar } from "../../lib/notion/editorial";
import { settle } from "../../lib/settle";
import { buildMonth, monthKey } from "../../lib/social/calendar-month";

export const dynamic = "force-dynamic";

/** Il calendario: what goes out on which day, and what state it is in. Read only. */
export default async function CalendarioPage({ searchParams }: { searchParams: Promise<{ m?: string | string[] }> }) {
  const { m } = await searchParams;
  const now = new Date();
  const [calendar, cancello] = await Promise.all([
    settle(getContentCalendar),
    // Only decides where a post opens: never worth holding the month for.
    settle(() => loadCancelloStateWithin(3_000)),
  ]);
  const key = monthKey(typeof m === "string" ? m : undefined, now);
  const atGate = new Set((cancello.data?.calendar ?? []).map((r) => r.rowId));
  const month = buildMonth(calendar.data ?? [], key, atGate, now);
  const thisMonth = monthKey(undefined, now);
  return (
    <>
      <PageHead
        title={<span className="inline-block first-letter:uppercase">{month.label}</span>}
        lead={!calendar.data ? undefined : month.total === 0 ? "Niente in calendario." : month.total === 1 ? "Un'uscita in calendario." : `${month.total} uscite in calendario.`}
        action={
          <nav className="flex flex-wrap gap-2" aria-label="Mese">
            <Link className="act-quiet" href={`/calendario?m=${month.previous}`}><Icon name="arrow" size={20} className="rotate-180" /><span className="sr-only">Mese precedente</span></Link>
            {key !== thisMonth && <Link className="act-quiet" href="/calendario">Questo mese</Link>}
            <Link className="act-quiet" href={`/calendario?m=${month.next}`}><Icon name="arrow" size={20} /><span className="sr-only">Mese successivo</span></Link>
          </nav>
        }
      />
      {calendar.data
        ? <CalendarMonth month={month} />
        : <p className="notice mx-10 w-fit max-sm:mx-5" role="alert">Il calendario non risponde. Ricarica la pagina tra poco.</p>}
    </>
  );
}
