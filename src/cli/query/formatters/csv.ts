// Shape-tagged envelope describing tabular CSV output. The table formatter
// converts richer envelope shapes (Dora, distributions, drill-through) into
// one of these three canonical shapes before handing them to CSV output.
export type CsvEnvelope =
  | { shape: 'distribution'; rows: DistributionRow[] }
  | { shape: 'trend'; rows: TrendRow[] }
  | { shape: 'list'; rows: ListRow[] };

export interface DistributionRow {
  metric: string;
  n: number;
  min: number | null;
  p50: number | null;
  p85: number | null;
  p95: number | null;
  max: number | null;
}

export interface TrendRow {
  weekStart: string;
  value: number | null;
}

export interface ListRow {
  id: string;
  category: string;
  space: string;
  definition: string;
}

const HEADERS: Record<CsvEnvelope['shape'], string[]> = {
  distribution: ['metric', 'n', 'min', 'p50', 'p85', 'p95', 'max'],
  trend: ['weekStart', 'value'],
  list: ['id', 'category', 'space', 'definition'],
};

export function formatCsv(env: CsvEnvelope): string {
  const header = HEADERS[env.shape].join(',');
  if (env.rows.length === 0) return header;

  const bodyRows = env.rows.map((row) => {
    const cols = HEADERS[env.shape].map((h) =>
      quote(String((row as unknown as Record<string, unknown>)[h] ?? '')),
    );
    return cols.join(',');
  });
  return [header, ...bodyRows].join('\n');
}

function quote(value: string): string {
  // RFC 4180: quote the field only if it contains comma, quote, CR, or LF.
  // Inside a quoted field, every quote is doubled.
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}
