import type { Command } from 'commander';
import { METRICS } from '../../../metrics/registry.js';
import { formatJson } from '../formatters/json.js';
import { formatTable, type ListRow } from '../formatters/table.js';
import { detectFormat, shouldUseColor, shouldUseUnicode } from '../output-target.js';

/**
 * `dev-metrics list` — discovery surface. Reads from the registry; no DB, no
 * filter flags.
 */
export function runList(opts: {
  verbose: boolean;
  format?: 'json' | 'table' | 'csv';
  tty: boolean;
  noColor: boolean;
  lang?: string;
  lcAll?: string;
}): void {
  const format = detectFormat({ tty: opts.tty, explicit: opts.format });

  if (format === 'json') {
    process.stdout.write(`${formatJson({ metrics: METRICS })}\n`);
    return;
  }

  const rows: ListRow[] = Object.values(METRICS).map((m) => ({
    id: m.id,
    category: categoryFor(m.id),
    space: m.space.join('·'),
    definition: opts.verbose
      ? `${m.definition}\nformula: ${m.formula}\nprereqs: ${m.prerequisites.join(', ') || '(none)'}${m.notes ? `\nnotes: ${m.notes}` : ''}`
      : m.definition,
  }));

  process.stdout.write(
    `${formatTable(
      { shape: 'list', rows },
      {
        color: shouldUseColor({ tty: opts.tty, noColor: opts.noColor }),
        unicode: shouldUseUnicode({ lang: opts.lang, lcAll: opts.lcAll }),
        stderrSink: (s) => process.stderr.write(`${s}\n`),
      },
    )}\n`,
  );
}

/** Derive a short category slug from the metric id (dora_df → dora). */
function categoryFor(metricId: string): string {
  const parts = metricId.split('_');
  return parts[0] ?? metricId;
}

export function registerListCommand(program: Command): void {
  program
    .command('list')
    .description('List every available metric (id, category, SPACE, definition).')
    .option('--verbose', 'include formula + prereqs + notes', false)
    .option('--format <fmt>', 'output format override (json|table|csv)')
    .option('--json', 'shorthand for --format json')
    .option('--table', 'shorthand for --format table')
    .option('--csv', 'shorthand for --format csv')
    .action(
      (cmdOpts: {
        verbose?: boolean;
        format?: 'json' | 'table' | 'csv';
        json?: boolean;
        table?: boolean;
        csv?: boolean;
      }) => {
        const format =
          cmdOpts.format ??
          (cmdOpts.json ? 'json' : cmdOpts.table ? 'table' : cmdOpts.csv ? 'csv' : undefined);
        runList({
          verbose: Boolean(cmdOpts.verbose),
          format,
          tty: Boolean(process.stdout.isTTY),
          noColor: Boolean(process.env.NO_COLOR),
          lang: process.env.LANG,
          lcAll: process.env.LC_ALL,
        });
      },
    );
}
