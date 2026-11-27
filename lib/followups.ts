import { db, type Settings } from "./db";

/**
 * Follow-up schedule.
 *
 * For every show that has been pitched and is still "contacted", work out when the
 * next follow-up is due (using the wait times in Settings), and whether it has already
 * been drafted. Also returns what has already been sent, so the calendar shows history.
 */

export type FollowupState = "sent" | "scheduled" | "due" | "drafted" | "approved";

export type FollowupEvent = {
  showId: number;
  title: string;
  hostName: string | null;
  /** Calendar date in the Settings timezone, YYYY-MM-DD */
  date: string;
  /** sent = something that went out; followup = upcoming follow-up; close = sequence ends */
  kind: "sent" | "followup" | "close";
  /** sent: 0 (pitch), 1, 2. followup: 1 or 2. close: 3 */
  step: number;
  state: FollowupState;
  pitchId?: number;
};

export type PitchRow = {
  show_id: number;
  title: string;
  host_name: string | null;
  show_status: string;
  pitch_id: number;
  step: number;
  pstatus: string;
  sent_at: Date | string | null;
  created_at: Date | string;
};

// ---------- date helpers (all calendar maths is done on YYYY-MM-DD strings) ----------

export function tzDate(d: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(ymd: string): number {
  return new Date(`${ymd}T00:00:00Z`).getUTCDay();
}

/** Sending only happens on weekdays, so a weekend due date moves to Monday. */
export function rollToWeekday(ymd: string): string {
  const w = weekday(ymd);
  if (w === 6) return addDays(ymd, 2);
  if (w === 0) return addDays(ymd, 1);
  return ymd;
}

export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export function isMonth(v: string | undefined): v is string {
  return !!v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

export function fmtDay(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function fmtMonth(ym: string): string {
  return new Date(`${ym}-01T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

export type CalendarCell = { date: string; inMonth: boolean };

/** Monday-first month grid, padded to whole weeks. */
export function monthGrid(ym: string): CalendarCell[] {
  const first = `${ym}-01`;
  const lead = (weekday(first) + 6) % 7; // Monday = 0
  const [y, m] = ym.split("-").map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const total = Math.ceil((lead + days) / 7) * 7;
  const start = addDays(first, -lead);
  return Array.from({ length: total }, (_, i) => {
    const date = addDays(start, i);
    return { date, inMonth: date.slice(0, 7) === ym };
  });
}

// ---------- schedule builder ----------

export function buildEvents(rows: PitchRow[], s: Pick<Settings, "timezone" | "followup1_days" | "followup2_days">, now = new Date()): FollowupEvent[] {
  const today = tzDate(now, s.timezone);
  const byShow = new Map<number, PitchRow[]>();
  for (const r of rows) {
    const list = byShow.get(r.show_id) ?? [];
    list.push(r);
    byShow.set(r.show_id, list);
  }

  const events: FollowupEvent[] = [];
  for (const list of byShow.values()) {
    const head = list[0];
    const base = { showId: head.show_id, title: head.title, hostName: head.host_name };
    const sent = list.filter((r) => r.pstatus === "sent").sort((a, b) => a.step - b.step);

    for (const r of sent) {
      events.push({
        ...base,
        date: tzDate(new Date(r.sent_at ?? r.created_at), s.timezone),
        kind: "sent",
        step: r.step,
        state: "sent",
        pitchId: r.pitch_id,
      });
    }

    // Upcoming items only exist while the show is still in an active sequence.
    if (head.show_status !== "contacted" || sent.length === 0) continue;
    const last = sent[sent.length - 1];
    const wait = last.step === 0 ? s.followup1_days : s.followup2_days;
    const dueAt = new Date(new Date(last.sent_at ?? last.created_at).getTime() + wait * 86_400_000);
    const date = rollToWeekday(tzDate(dueAt, s.timezone));
    const nextStep = last.step + 1;

    if (nextStep > 2) {
      // Closing needs no drafting; the scheduled run just marks the show "no response".
      events.push({ ...base, date, kind: "close", step: 3, state: "scheduled" });
      continue;
    }

    const pending = list.find((r) => r.step === nextStep && (r.pstatus === "draft" || r.pstatus === "approved"));
    const state: FollowupState = pending
      ? pending.pstatus === "approved"
        ? "approved"
        : "drafted"
      : date <= today
        ? "due"
        : "scheduled";
    events.push({ ...base, date, kind: "followup", step: nextStep, state, pitchId: pending?.pitch_id });
  }

  return events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

export async function loadFollowupEvents(
  s: Pick<Settings, "timezone" | "followup1_days" | "followup2_days">,
  now = new Date(),
): Promise<FollowupEvent[]> {
  const rows = (await db()`
    select sh.id as show_id, sh.title, to_jsonb(sh)->>'host_name' as host_name, sh.status as show_status,
           p.id as pitch_id, p.step, p.status as pstatus, p.sent_at, p.created_at
    from pitches p join shows sh on sh.id = p.show_id
    where p.status in ('sent', 'draft', 'approved')
      and (sh.status = 'contacted' or (p.status = 'sent' and p.sent_at > now() - interval '180 days'))
    order by p.show_id, p.step`) as unknown as PitchRow[];
  return buildEvents(rows, s, now);
}

export function summarize(events: FollowupEvent[], tz: string, now = new Date()) {
  const today = tzDate(now, tz);
  const weekEnd = addDays(today, 7);
  const upcoming = events.filter((e) => e.kind === "followup");
  return {
    due: upcoming.filter((e) => e.state === "due").length,
    review: upcoming.filter((e) => e.state === "drafted").length,
    thisWeek: upcoming.filter((e) => e.state === "scheduled" && e.date <= weekEnd).length,
    total: upcoming.length,
  };
}
