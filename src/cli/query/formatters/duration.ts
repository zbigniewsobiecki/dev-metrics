export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '—';
  if (seconds === 0) return '0s';

  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);

  // Emit the two largest non-zero units. For anything under a minute we show
  // only seconds.
  const parts: string[] = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0) parts.push(`${h}h`);
  if (m > 0 && parts.length < 2) parts.push(`${m}m`);
  if (s > 0 && parts.length < 2 && d === 0 && h === 0) parts.push(`${s}s`);

  return parts.length > 0 ? parts.slice(0, 2).join('') : '0s';
}
