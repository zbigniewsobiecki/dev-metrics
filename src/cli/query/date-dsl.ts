const RELATIVE_RE = /^(\d+)([dwmy])$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}(T|$)/;

// UTC-aware arithmetic so that relative dates don't drift across DST boundaries
// (date-fns' default subDays crosses summer-time in Europe and shifts by an hour).
export function parseRelativeDate(input: string, ref: Date = new Date()): string {
  if (ISO_RE.test(input)) return input;

  const m = RELATIVE_RE.exec(input);
  if (!m) throw new Error(`Unparseable date: ${input}`);

  const amount = Number(m[1]);
  const unit = m[2];
  const result = new Date(ref);
  if (unit === 'd') {
    result.setUTCDate(result.getUTCDate() - amount);
  } else if (unit === 'w') {
    result.setUTCDate(result.getUTCDate() - amount * 7);
  } else if (unit === 'm') {
    result.setUTCMonth(result.getUTCMonth() - amount);
  } else {
    result.setUTCFullYear(result.getUTCFullYear() - amount);
  }
  return result.toISOString();
}
