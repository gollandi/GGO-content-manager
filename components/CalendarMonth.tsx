import Link from "next/link";
import { Icon } from "./Ui";
import type { Month, MonthPost, Tone } from "../lib/social/calendar-month";

const WEEKDAYS = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];

/** A field's colour says whose turn it is; the word beside it says it too. */
const FIELD: Record<Tone, string> = { turn: "field-sun", work: "field-stone", settled: "field-mint", late: "bg-[var(--alarm-wash)] text-alarm" };

function Post({ post }: { post: MonthPost }) {
  const body = (
    <>
      <span className="flex items-start gap-1.5 text-sm">
        {post.tone === "late" && <Icon name="alert" size={16} className="mt-0.5" />}
        <span>{[post.time, post.type, post.word].filter(Boolean).join(", ")}</span>
      </span>
      <span className="mt-0.5 block break-words font-semibold leading-snug text-ink group-hover:underline lg:line-clamp-4" title={post.title}>{post.title}</span>
    </>
  );
  const look = `group block min-h-11 px-3 py-2 ${FIELD[post.tone]}`;
  return post.external
    ? <a href={post.href} target="_blank" rel="noreferrer" className={look}>{body}<span className="sr-only"> (si apre in Notion)</span></a>
    : <Link href={post.href} className={look}>{body}<span className="sr-only"> (si apre al Cancello)</span></Link>;
}

/** A month of seven columns on a wide screen; on a narrow one, the days in a list. */
export function CalendarMonth({ month }: { month: Month }) {
  return (
    <>
      <div className="hidden grid-cols-7 border-t border-line px-10 lg:grid" aria-hidden="true">
        {WEEKDAYS.map((w) => <div key={w} className="px-2 py-2 text-soft">{w}</div>)}
      </div>
      <ol className="grid grid-cols-7 px-10 pb-9 max-lg:grid-cols-1 max-sm:px-5" aria-label={month.label}>
        {month.days.map((d) => (
          <li
            key={d.iso}
            aria-current={d.today ? "date" : undefined}
            className={`min-h-32 min-w-0 border-t border-line p-1.5 max-lg:min-h-0 max-lg:px-0 max-lg:py-3 ${d.inMonth ? "" : "max-lg:hidden"} ${d.posts.length === 0 && !d.today ? "max-lg:hidden" : ""}`}
          >
            <p className={`mb-1.5 px-1 tabular ${d.today ? "font-bold" : d.inMonth ? "" : "text-soft"}`}>
              <span className="lg:hidden">{d.label}</span>
              <span className="max-lg:hidden"><span className="sr-only">{d.label}</span><span aria-hidden="true">{d.day}</span></span>
              {d.today && <span>, oggi</span>}
            </p>
            {d.posts.length > 0 && (
              <ul className="space-y-1.5">{d.posts.map((p) => <li key={p.id}><Post post={p} /></li>)}</ul>
            )}
          </li>
        ))}
      </ol>
      {month.undated.length > 0 && (
        <details className="mx-10 mb-9 max-w-3xl border-y border-line max-sm:mx-5">
          <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 font-semibold">
            <span>Senza data</span><span className="tabular text-soft">{month.undated.length}</span>
          </summary>
          <ul className="space-y-1.5 pb-3">{month.undated.map((p) => <li key={p.id}><Post post={p} /></li>)}</ul>
        </details>
      )}
    </>
  );
}
