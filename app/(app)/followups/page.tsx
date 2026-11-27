import Link from "next/link";
import { getSettings } from "@/lib/db";
import {
  addMonths,
  fmtDay,
  fmtMonth,
  isMonth,
  loadFollowupEvents,
  monthGrid,
  tzDate,
  addDays,
  type FollowupEvent,
  type FollowupState,
} from "@/lib/followups";
import { draftFollowupNowAction } from "../../actions";
import { SubmitButton } from "@/components/SubmitButton";
import { Empty, Flash, PageHeader } from "@/components/ui";

export const maxDuration = 300;

const STATE_STYLE: Record<FollowupState, string> = {
  sent: "bg-paper text-muted",
  scheduled: "bg-accent-soft text-accent",
  due: "bg-warn-soft text-warn",
  drafted: "bg-warn-soft text-warn",
  approved: "bg-good-soft text-good",
};

const STATE_LABEL: Record<FollowupState, string> = {
  sent: "Sent",
  scheduled: "Scheduled",
  due: "Due, ready to draft",
  drafted: "Draft awaiting review",
  approved: "Approved, queued to send",
};

function chipLabel(e: FollowupEvent) {
  if (e.kind === "close") return "Close";
  if (e.step === 0) return "Pitch";
  return `FU${e.step}`;
}

function eventName(e: FollowupEvent) {
  if (e.kind === "close") return "Sequence closes if no reply";
  if (e.kind === "sent") return e.step === 0 ? "Pitch sent" : `Follow-up ${e.step} sent`;
  return `Follow-up ${e.step}`;
}

function StatePill({ state }: { state: FollowupState }) {
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${STATE_STYLE[state]}`}>
      {STATE_LABEL[state]}
    </span>
  );
}

function ViewToggle({ view, month }: { view: string; month: string }) {
  const base = "rounded-md px-3 py-1.5 text-sm";
  const on = "bg-white font-medium shadow-sm";
  const off = "text-muted hover:text-ink";
  return (
    <div className="inline-flex gap-1 rounded-lg border border-line bg-paper p-1">
      <Link href="/followups?view=list" className={`${base} ${view === "list" ? on : off}`}>
        List
      </Link>
      <Link href={`/followups?view=calendar&month=${month}`} className={`${base} ${view === "calendar" ? on : off}`}>
        Calendar
      </Link>
    </div>
  );
}

function DraftNowButton({ showId, label = "Draft now" }: { showId: number; label?: string }) {
  return (
    <form action={draftFollowupNowAction}>
      <input type="hidden" name="showId" value={showId} />
      <input type="hidden" name="returnTo" value="/followups" />
      <SubmitButton className="btn" pendingText="Drafting…">
        {label}
      </SubmitButton>
    </form>
  );
}

// ---------- list view ----------

function Row({ e, today }: { e: FollowupEvent; today: string }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
      <div className="min-w-0">
        <Link href={`/shows/${e.showId}`} className="font-medium hover:underline">
          {e.title}
        </Link>
        {e.hostName && <span className="text-sm text-muted"> · {e.hostName}</span>}
        <div className="mt-0.5 text-sm text-muted">
          {eventName(e)} · {e.date < today && e.state === "due" ? `was due ${fmtDay(e.date)}` : fmtDay(e.date)}
        </div>
      </div>
      <div className="flex items-center gap-3">
        <StatePill state={e.state} />
        {e.kind === "followup" && (e.state === "due" || e.state === "scheduled") && (
          <DraftNowButton showId={e.showId} label={e.state === "due" ? "Draft now" : "Draft early"} />
        )}
        {(e.state === "drafted" || e.state === "approved") && (
          <Link href="/queue" className="btn">
            Open queue
          </Link>
        )}
      </div>
    </li>
  );
}

function Section({ title, hint, items, today }: { title: string; hint?: string; items: FollowupEvent[]; today: string }) {
  if (!items.length) return null;
  return (
    <section className="mb-6">
      <h2 className="mb-1 text-sm font-semibold">
        {title} <span className="font-normal text-muted">({items.length})</span>
      </h2>
      {hint && <p className="mb-2 text-xs text-muted">{hint}</p>}
      <ul className="card divide-y divide-line">
        {items.map((e) => (
          <Row key={`${e.showId}-${e.kind}-${e.step}`} e={e} today={today} />
        ))}
      </ul>
    </section>
  );
}

function ListView({ events, today }: { events: FollowupEvent[]; today: string }) {
  const upcoming = events.filter((e) => e.kind !== "sent");
  if (!upcoming.length) {
    return (
      <Empty>
        No follow-ups yet. They start once a first pitch has been sent: each pitched show appears here with the date its next
        follow-up is due.
      </Empty>
    );
  }
  const weekEnd = addDays(today, 7);
  const scheduled = upcoming.filter((e) => e.state === "scheduled");
  return (
    <>
      <Section
        title="Ready to draft"
        hint="Due now. The scheduled run will draft these on its next weekday pass, or you can draft them yourself."
        items={upcoming.filter((e) => e.state === "due")}
        today={today}
      />
      <Section
        title="Waiting for your review"
        hint="Drafted. Nothing sends until you approve it in the Approval queue."
        items={upcoming.filter((e) => e.state === "drafted")}
        today={today}
      />
      <Section title="Approved and queued" items={upcoming.filter((e) => e.state === "approved")} today={today} />
      <Section title="Coming up in the next 7 days" items={scheduled.filter((e) => e.date <= weekEnd)} today={today} />
      <Section title="Later" items={scheduled.filter((e) => e.date > weekEnd)} today={today} />
    </>
  );
}

// ---------- calendar view ----------

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MAX_CHIPS = 3;

function Chip({ e }: { e: FollowupEvent }) {
  return (
    <Link
      href={`/shows/${e.showId}`}
      title={`${e.title}: ${eventName(e)} (${STATE_LABEL[e.state]})`}
      className={`block truncate rounded px-1.5 py-0.5 text-[11px] leading-tight ${STATE_STYLE[e.state]} hover:opacity-80`}
    >
      <span className="font-semibold">{chipLabel(e)}</span> {e.title}
    </Link>
  );
}

function CalendarView({ events, month, today }: { events: FollowupEvent[]; month: string; today: string }) {
  const cells = monthGrid(month);
  const byDate = new Map<string, FollowupEvent[]>();
  for (const e of events) {
    const list = byDate.get(e.date) ?? [];
    list.push(e);
    byDate.set(e.date, list);
  }
  const thisMonth = today.slice(0, 7);

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href={`/followups?view=calendar&month=${addMonths(month, -1)}`} className="btn" aria-label="Previous month">
            ←
          </Link>
          <h2 className="min-w-40 text-center font-serif text-xl">{fmtMonth(month)}</h2>
          <Link href={`/followups?view=calendar&month=${addMonths(month, 1)}`} className="btn" aria-label="Next month">
            →
          </Link>
          {month !== thisMonth && (
            <Link href={`/followups?view=calendar&month=${thisMonth}`} className="btn">
              Today
            </Link>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {(["sent", "scheduled", "due", "approved"] as FollowupState[]).map((st) => (
            <span key={st} className={`rounded px-1.5 py-0.5 ${STATE_STYLE[st]}`}>
              {st === "due" ? "Due / awaiting review" : STATE_LABEL[st].split(",")[0]}
            </span>
          ))}
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="grid grid-cols-7 border-b border-line bg-paper text-center text-xs font-medium text-muted">
          {DOW.map((d) => (
            <div key={d} className="px-1 py-2">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((c, i) => {
            const list = byDate.get(c.date) ?? [];
            const isToday = c.date === today;
            const weekend = i % 7 >= 5;
            const shown = list.slice(0, MAX_CHIPS);
            const rest = list.slice(MAX_CHIPS);
            return (
              <div
                key={c.date}
                className={`min-h-24 min-w-0 border-b border-r border-line p-1.5 ${c.inMonth ? "" : "bg-paper/60"} ${
                  weekend ? "bg-paper/40" : ""
                }`}
              >
                <div className="mb-1 flex justify-end">
                  <span
                    className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs ${
                      isToday ? "bg-accent font-semibold text-white" : c.inMonth ? "text-ink/80" : "text-muted/60"
                    }`}
                  >
                    {Number(c.date.slice(8))}
                  </span>
                </div>
                <div className="space-y-1">
                  {shown.map((e) => (
                    <Chip key={`${e.showId}-${e.kind}-${e.step}`} e={e} />
                  ))}
                  {rest.length > 0 && (
                    <details>
                      <summary className="cursor-pointer text-[11px] text-muted hover:text-ink">+{rest.length} more</summary>
                      <div className="mt-1 space-y-1">
                        {rest.map((e) => (
                          <Chip key={`${e.showId}-${e.kind}-${e.step}`} e={e} />
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <p className="mt-3 text-xs text-muted">
        <span className="font-semibold">Pitch</span> = first email, <span className="font-semibold">FU1/FU2</span> = follow-ups,{" "}
        <span className="font-semibold">Close</span> = the sequence ends if there&apos;s no reply. Weekend due dates move to Monday.
      </p>
    </>
  );
}

// ---------- page ----------

export default async function FollowupsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; month?: string; msg?: string }>;
}) {
  const { view: v, month: m, msg } = await searchParams;
  const view = v === "calendar" ? "calendar" : "list";
  const s = await getSettings();
  const today = tzDate(new Date(), s.timezone);
  const month = isMonth(m) ? m : today.slice(0, 7);
  const events = await loadFollowupEvents(s).catch(() => null);

  return (
    <>
      <PageHeader
        title="Follow-ups"
        subtitle={`Each pitch gets two follow-ups: ${s.followup1_days} days after the pitch, then ${s.followup2_days} days after that. Nothing sends until you approve it.`}
      >
        <ViewToggle view={view} month={month} />
      </PageHeader>
      <Flash msg={msg} />
      {events === null ? (
        <p className="text-sm text-muted">Couldn&apos;t load the schedule. Check the database connection.</p>
      ) : view === "calendar" ? (
        <CalendarView events={events} month={month} today={today} />
      ) : (
        <ListView events={events} today={today} />
      )}
    </>
  );
}
