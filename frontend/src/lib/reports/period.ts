/** Periods a report can cover. */
export const PERIODS = ['day', 'week', 'month', 'custom'] as const;
export type Period = (typeof PERIODS)[number];

/** Calendar dates like `2026-12-31`, both included. */
export interface DateRange {
  start: string;
  end: string;
}

const DAY_MS = 86_400_000;
const parse = (date: string) => new Date(`${date}T00:00:00Z`);
const format = (date: Date) => date.toISOString().slice(0, 10);

/** Whether text is a calendar date that exists. The address bar can hold anything. */
export function isDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = parse(text);
  return !Number.isNaN(date.getTime()) && format(date) === text;
}

/** Today in the shops' time zone, whatever the device is set to. */
export function shopToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** A date some days later, or earlier when negative. */
export function addDays(date: string, days: number): string {
  return format(new Date(parse(date).getTime() + days * DAY_MS));
}

const daysIn = ({ start, end }: DateRange) => Math.round((parse(end).getTime() - parse(start).getTime()) / DAY_MS) + 1;

const monthOf = (date: string, offset = 0): DateRange => {
  const day = parse(date);
  const year = day.getUTCFullYear();
  const month = day.getUTCMonth() + offset;
  return { start: format(new Date(Date.UTC(year, month, 1))), end: format(new Date(Date.UTC(year, month + 1, 0))) };
};

/** The day, Monday to Sunday week, or calendar month holding a date. */
export function periodRange(period: Exclude<Period, 'custom'>, date: string): DateRange {
  if (period === 'day') return { start: date, end: date };
  if (period === 'month') return monthOf(date);
  const start = addDays(date, -((parse(date).getUTCDay() + 6) % 7));
  return { start, end: addDays(start, 6) };
}

/** A date inside the period before or after this one. */
export function stepPeriod(period: Exclude<Period, 'custom'>, date: string, step: 1 | -1): string {
  if (period === 'month') return monthOf(date, step).start;
  return addDays(date, step * (period === 'week' ? 7 : 1));
}

/**
 * What to compare a period with. One still running is compared with the same
 * number of days, or every Monday would look like a disaster.
 *
 * @param today - From `shopToday`.
 */
export function previousRange(period: Period, range: DateRange, today: string): DateRange {
  const isRunning = range.start <= today && today < range.end;
  const elapsed = daysIn(isRunning ? { start: range.start, end: today } : range);
  if (period === 'month') {
    const before = monthOf(range.start, -1);
    if (!isRunning) return before;
    const sameDays = addDays(before.start, elapsed - 1);
    return { start: before.start, end: sameDays < before.end ? sameDays : before.end };
  }
  const start = addDays(range.start, -daysIn(range));
  return { start, end: addDays(start, elapsed - 1) };
}

const text = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(parse(date));

/** One date as people read it, e.g. `Mon 21 Dec`. */
export function describeDay(date: string): string {
  return text(date, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
}

/** The dates of a range, always spelled out so nobody has to guess what a week covers. */
export function describeRange({ start, end }: DateRange): string {
  const year = text(end, { year: 'numeric' });
  if (start === end) return `${describeDay(start)} ${year}`;
  const from = start.slice(0, 4) === end.slice(0, 4) ? describeDay(start) : `${describeDay(start)} ${start.slice(0, 4)}`;
  return `${from} to ${describeDay(end)} ${year}`;
}
