import { sql } from 'drizzle-orm';
import { isCanonicalUtcIso, toUtcIso } from '../util/dates.js';
import type { Db } from './client.js';

export interface NormalizeSummary {
  table: string;
  column: string;
  rewritten: number;
  scanned: number;
}

interface ColumnSpec {
  table: string;
  column: string;
  pk: string;
}

const COLUMN_SPECS: ColumnSpec[] = [
  { table: 'jira_issue_changelog', column: 'created', pk: 'id' },
  { table: 'jira_issues', column: 'created', pk: 'id' },
  { table: 'jira_issues', column: 'updated', pk: 'id' },
  { table: 'jira_issues', column: 'resolutiondate', pk: 'id' },
  { table: 'jira_comments', column: 'created', pk: 'id' },
  { table: 'jira_comments', column: 'updated', pk: 'id' },
  { table: 'jira_worklogs', column: 'created', pk: 'id' },
  { table: 'jira_worklogs', column: 'updated', pk: 'id' },
  { table: 'jira_worklogs', column: 'started', pk: 'id' },
  { table: 'jira_sprints', column: 'start_date', pk: 'id' },
  { table: 'jira_sprints', column: 'end_date', pk: 'id' },
  { table: 'jira_sprints', column: 'complete_date', pk: 'id' },
  { table: 'jira_sprints', column: 'created_date', pk: 'id' },
];

/**
 * One-shot maintenance: walk every Jira timestamp column and rewrite any value
 * that isn't already canonical UTC ISO. Used by the
 * `dev-metrics maintenance normalize-timestamps` subcommand.
 *
 * Idempotent — safe to run multiple times. Rows whose value is already
 * canonical are left alone.
 *
 * Uses dynamic table/column references via `sql.identifier` (safely quoted)
 * and parameterized bindings for values — no string interpolation.
 */
export async function normalizeTimestamps(db: Db): Promise<NormalizeSummary[]> {
  const summaries: NormalizeSummary[] = [];

  for (const spec of COLUMN_SPECS) {
    let rewritten = 0;
    const tableId = sql.identifier(spec.table);
    const columnId = sql.identifier(spec.column);
    const pkId = sql.identifier(spec.pk);

    const rows = (await db.all(
      sql`SELECT ${pkId} AS pk, ${columnId} AS val FROM ${tableId} WHERE ${columnId} IS NOT NULL`,
    )) as Array<{ pk: string | number; val: string | number | null }>;
    const scanned = rows.length;

    for (const row of rows) {
      if (row.val === null) continue;
      const original = String(row.val);
      if (isCanonicalUtcIso(original)) continue;
      let normalized: string;
      try {
        normalized = toUtcIso(typeof row.val === 'number' ? row.val : original);
      } catch {
        // Unparseable — leave as-is rather than corrupt the row.
        continue;
      }
      await db.run(
        sql`UPDATE ${tableId} SET ${columnId} = ${normalized} WHERE ${pkId} = ${row.pk}`,
      );
      rewritten += 1;
    }
    summaries.push({ table: spec.table, column: spec.column, rewritten, scanned });
  }

  return summaries;
}
