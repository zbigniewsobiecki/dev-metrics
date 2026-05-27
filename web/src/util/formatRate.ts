/**
 * Format a count-over-window as a cadence ("0.6 deploys / day") plus an
 * absolute framing ("17 deploys in 28 days"). Auto-picks the cadence unit
 * so the headline stays comprehensible regardless of timeframe.
 *
 * Thresholds are inclusive: rate ≥ 1/day → "/day"; rate < 1/day but ≥ 1/week
 * → "/week"; etc. Below ~1/month we stop showing a rate and let the caller
 * fall back to the absolute framing.
 */
export interface Noun {
  singular: string;
  plural: string;
}

export interface RateFraming {
  /** Headline number, e.g. "0.6", or null when cadence would be misleading. */
  rateValue: string | null;
  /** Headline unit label, e.g. "deploys / day", or null when rateValue is null. */
  rateUnit: string | null;
  /** Absolute framing, e.g. "17 deploys in 28 days". Always populated. */
  absolute: string;
}

export function windowDurationDays(fromIso: string, toIso: string): number {
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);
  // Floor so the UI's "T23:59:59Z" end-of-day tail doesn't inflate the day
  // count (e.g. 28.999 days should read as "28 days", not "29"). A sub-day
  // window still clamps to 1 so we never divide by zero.
  const days = Math.floor((to - from) / 86_400_000);
  return Math.max(1, days);
}

export function formatRate(
  count: number,
  fromIso: string,
  toIso: string,
  noun: Noun,
): RateFraming {
  const days = windowDurationDays(fromIso, toIso);
  const absoluteNoun = count === 1 ? noun.singular : noun.plural;
  const absolute = `${count} ${absoluteNoun} in ${days} days`;

  if (count <= 0) {
    return { rateValue: null, rateUnit: null, absolute };
  }

  const perDay = count / days;
  // /day wins down to ~1-per-3-days (0.3), matching the common "X deploys a day"
  // framing. Below that, /week reads more naturally.
  if (perDay >= 0.3) {
    return {
      rateValue: perDay.toFixed(1),
      rateUnit: `${noun.plural} / day`,
      absolute,
    };
  }
  const perWeek = perDay * 7;
  if (perWeek >= 1) {
    return {
      rateValue: perWeek.toFixed(1),
      rateUnit: `${noun.plural} / week`,
      absolute,
    };
  }
  const perMonth = perDay * 30;
  if (perMonth >= 1) {
    return {
      rateValue: perMonth.toFixed(1),
      rateUnit: `${noun.plural} / month`,
      absolute,
    };
  }
  return { rateValue: null, rateUnit: null, absolute };
}
