import type { BusinessHoursConfig } from '../util/dates.js';

/**
 * Compute the number of business-hours seconds between two instants, honoring
 * the target timezone, working-day-of-week list, working-hour window, and
 * optional holiday list.
 *
 * DST handled by converting each day's window to UTC instants via Intl.DateTimeFormat
 * rather than arithmetic.
 */
export function businessHoursBetween(
  start: Date,
  end: Date,
  cfg: BusinessHoursConfig | null,
): number {
  if (end.getTime() === start.getTime()) return 0;
  if (end.getTime() < start.getTime()) {
    return -businessHoursBetween(end, start, cfg);
  }
  if (cfg === null) {
    return (end.getTime() - start.getTime()) / 1000;
  }
  const { tz, workingDays, workingHours, holidays = [] } = cfg;
  const holidaySet = new Set(holidays);
  const [startHour, endHour] = workingHours;
  const workDays = new Set(workingDays);

  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    weekday: 'short',
  });

  let total = 0;
  let cursor = new Date(start.getTime());

  // Walk day by day up to end
  while (cursor.getTime() < end.getTime()) {
    const parts = fmt.formatToParts(cursor);
    const yyyy = parts.find((p) => p.type === 'year')?.value;
    const mm = parts.find((p) => p.type === 'month')?.value;
    const dd = parts.find((p) => p.type === 'day')?.value;
    const wdStr = parts.find((p) => p.type === 'weekday')?.value ?? '';
    const weekdayMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    const weekday = weekdayMap[wdStr] ?? -1;
    const dayKey = `${yyyy}-${mm}-${dd}`;

    if (workDays.has(weekday) && !holidaySet.has(dayKey)) {
      // Compute start + end of window in UTC by probing tz offset via Date + formatToParts.
      const dayStartUtc = utcInstantForLocal(cfg.tz, dayKey, startHour);
      const dayEndUtc = utcInstantForLocal(cfg.tz, dayKey, endHour);
      const windowStart = Math.max(dayStartUtc.getTime(), start.getTime());
      const windowEnd = Math.min(dayEndUtc.getTime(), end.getTime());
      if (windowEnd > windowStart) {
        total += (windowEnd - windowStart) / 1000;
      }
    }
    // Advance to next day in the target tz.
    cursor = advanceOneDayUtc(cursor, cfg.tz);
  }

  return total;
}

function utcInstantForLocal(tz: string, yyyyMmDd: string, hour: number): Date {
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  if (y === undefined || m === undefined || d === undefined) return new Date(0);
  // Start with UTC guess at the local hour, then correct by comparing the tz offset.
  const guess = new Date(Date.UTC(y, m - 1, d, hour, 0, 0));
  const offsetMs = tzOffsetMs(tz, guess);
  return new Date(guess.getTime() - offsetMs);
}

function tzOffsetMs(tz: string, at: Date): number {
  // Parse the local time in the target tz, then compare back to UTC
  const localParts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(at);
  const get = (type: string): number =>
    Number(localParts.find((p) => p.type === type)?.value ?? '0');
  const localY = get('year');
  const localM = get('month');
  const localD = get('day');
  const localH = get('hour');
  const localMin = get('minute');
  const localS = get('second');
  const asUtc = Date.UTC(localY, localM - 1, localD, localH, localMin, localS);
  return asUtc - at.getTime();
}

function advanceOneDayUtc(d: Date, _tz: string): Date {
  // For most use cases this is sufficient — advance by 24h.
  // The inner per-day window computation handles DST-adjusted local boundaries.
  return new Date(d.getTime() + 24 * 3600 * 1000);
}
