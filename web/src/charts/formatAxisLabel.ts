/**
 * Axis-label formatters for time-valued chart categories. Bring back date
 * context that was previously lost when the axis rendered raw ISO strings
 * like "2026-W15" or "2026-04-15".
 *
 * Short forms are for tick marks (constrained width). Long forms are for
 * tooltip headers (where we can be verbose and keep the original identifier).
 */

const MONTH_ABBR = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const WEEKDAY_ABBR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const ISO_WEEK_RE = /^(\d{4})-W(\d{2})$/;
const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Resolve an ISO week label ("2026-W15") to its Monday, in UTC. */
function isoWeekToMonday(isoWeek: string): Date | null {
  const m = ISO_WEEK_RE.exec(isoWeek);
  if (!m) return null;
  const year = Number(m[1]);
  const week = Number(m[2]);
  // Jan 4 is guaranteed to be in ISO week 1. Step back to its Monday, then
  // advance (week - 1) weeks to reach the Monday of the requested week.
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Dow = jan4.getUTCDay() || 7;
  const monW1 = new Date(jan4);
  monW1.setUTCDate(jan4.getUTCDate() - (jan4Dow - 1));
  const target = new Date(monW1);
  target.setUTCDate(monW1.getUTCDate() + 7 * (week - 1));
  return target;
}

function parseIsoDay(iso: string): Date | null {
  const m = ISO_DAY_RE.exec(iso);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

export function formatWeekTick(isoWeek: string): string {
  const d = isoWeekToMonday(isoWeek);
  if (!d) return isoWeek;
  return `${MONTH_ABBR[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function formatWeekLong(isoWeek: string): string {
  const d = isoWeekToMonday(isoWeek);
  if (!d) return isoWeek;
  const year = d.getUTCFullYear();
  return `Week of ${MONTH_ABBR[d.getUTCMonth()]} ${d.getUTCDate()}, ${year} (W${isoWeek.split('-W')[1]})`;
}

export function formatDayTick(iso: string): string {
  const d = parseIsoDay(iso);
  if (!d) return iso;
  return `${MONTH_ABBR[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function formatDayLong(iso: string): string {
  const d = parseIsoDay(iso);
  if (!d) return iso;
  return `${WEEKDAY_ABBR[d.getUTCDay()]}, ${MONTH_ABBR[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}
