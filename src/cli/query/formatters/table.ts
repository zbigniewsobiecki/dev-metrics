import Table from 'cli-table3';
import { formatDuration } from './duration.js';
import { formatNBadge } from './n-badge.js';

export interface TableOpts {
  color: boolean;
  unicode: boolean;
  /** Sink for prereq warnings — formatter keeps stdout clean. */
  stderrSink: (line: string) => void;
}

export interface DistributionRow {
  metric: string;
  n: number;
  min: number | null;
  p50: number | null;
  p85: number | null;
  p95: number | null;
  max: number | null;
  unit: 'seconds' | 'count' | 'ratio' | 'percent' | 'score';
  prereq?: { ok: boolean; reason?: string };
}

export interface DoraRow {
  metric: string;
  value: number | null;
  unit: string;
  n: number;
  space: string;
}

export interface ListRow {
  id: string;
  category: string;
  space: string;
  definition: string;
}

export interface TrendRow {
  weekStart: string;
  value: number | null;
}

/** Key-value pair shape for drill-through (PR detail, issue detail, scope summary). */
export interface KeyValueRow {
  key: string;
  value: string;
}

export type TableEnvelope =
  | { shape: 'distribution'; rows: DistributionRow[] }
  | { shape: 'dora'; rows: DoraRow[] }
  | { shape: 'list'; rows: ListRow[] }
  | { shape: 'trend'; rows: TrendRow[] }
  | { shape: 'keyValue'; rows: KeyValueRow[] };

export function formatTable(env: TableEnvelope, opts: TableOpts): string {
  // Surface prereq warnings to stderr before rendering the data table so the
  // operator sees them first; stdout stays clean for downstream pipes.
  if (env.shape === 'distribution') {
    for (const row of env.rows) {
      if (row.prereq && row.prereq.ok === false) {
        const reason = row.prereq.reason ?? 'prereq not satisfied';
        opts.stderrSink(`prereq (${row.metric}): ${reason}`);
      }
    }
  }

  switch (env.shape) {
    case 'distribution':
      return renderDistribution(env.rows, opts);
    case 'dora':
      return renderDora(env.rows, opts);
    case 'list':
      return renderList(env.rows, opts);
    case 'trend':
      return renderTrend(env.rows, opts);
    case 'keyValue':
      return renderKeyValue(env.rows, opts);
  }
}

function renderKeyValue(rows: KeyValueRow[], opts: TableOpts): string {
  const table = new Table({ head: ['key', 'value'], style: styleFor(opts) });
  for (const row of rows) {
    table.push([row.key, row.value]);
  }
  return table.toString();
}

function styleFor(opts: TableOpts): { head: string[]; border: string[] } {
  // cli-table3 uses chalk keys ('red', 'gray', etc.) as style hints. Passing
  // empty arrays disables all ANSI so the output is pure ASCII when the caller
  // asked for no colour.
  return opts.color ? { head: ['cyan'], border: ['gray'] } : { head: [], border: [] };
}

function renderDistribution(rows: DistributionRow[], opts: TableOpts): string {
  const table = new Table({
    head: ['metric', 'n', 'min', 'p50', 'p85', 'p95', 'max'],
    style: styleFor(opts),
  });
  for (const row of rows) {
    const v = (x: number | null): string =>
      row.unit === 'seconds' ? formatDuration(x) : x === null ? '—' : String(x);
    table.push([
      row.metric,
      formatNBadge(row.n, { color: opts.color, unicode: opts.unicode }),
      v(row.min),
      v(row.p50),
      v(row.p85),
      v(row.p95),
      v(row.max),
    ]);
  }
  return table.toString();
}

function renderDora(rows: DoraRow[], opts: TableOpts): string {
  const table = new Table({
    head: ['metric', 'value', 'unit', 'n', 'SPACE'],
    style: styleFor(opts),
  });
  for (const row of rows) {
    const value =
      row.unit === 'seconds'
        ? formatDuration(row.value)
        : row.value === null
          ? '—'
          : String(row.value);
    table.push([
      row.metric,
      value,
      row.unit,
      formatNBadge(row.n, { color: opts.color, unicode: opts.unicode }),
      row.space,
    ]);
  }
  return table.toString();
}

function renderList(rows: ListRow[], opts: TableOpts): string {
  const table = new Table({
    head: ['ID', 'category', 'SPACE', 'definition'],
    colWidths: [24, 12, 10, 60],
    wordWrap: true,
    style: styleFor(opts),
  });
  for (const row of rows) {
    table.push([row.id, row.category, row.space, row.definition]);
  }
  return table.toString();
}

function renderTrend(rows: TrendRow[], opts: TableOpts): string {
  const table = new Table({ head: ['weekStart', 'value'], style: styleFor(opts) });
  for (const row of rows) {
    const value = row.value === null ? '—' : String(row.value);
    const weekStart = row.weekStart.slice(0, 10); // drop the time portion for readability
    table.push([weekStart, value]);
  }
  return table.toString();
}
