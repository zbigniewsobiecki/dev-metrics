import type { Command } from 'commander';
import { Option } from 'commander';
import { parseCliFilters } from '../filters.js';
import { formatCsv } from '../formatters/csv.js';
import { formatJson } from '../formatters/json.js';
import { formatTable, type TableEnvelope } from '../formatters/table.js';
import { formatMetricHelp } from '../help.js';
import { type RunOptions, runCommand, UsageError } from '../run-command.js';
import { resolveDispatch } from './dispatch.js';

/** Build the shared filter-option block. All metric-scoped commands reuse this. */
export function sharedFilterOptions(): Option[] {
  return [
    new Option('-f, --from <date>', 'window start (ISO8601 or relative: 30d, 2w, 3m)'),
    new Option('-t, --to <date>', 'window end (ISO8601 or relative)'),
    new Option('--repos <csv>', 'comma-separated repos (owner/name)'),
    new Option('--jira-projects <csv>', 'comma-separated Jira project keys'),
    new Option('--team <name>', 'team name (from config)'),
    new Option('--include-bots', 'include bot-authored PRs').default(false),
    new Option('--business-hours', 'subtract out-of-hours from durations').default(false),
    new Option('--board-id <n>', 'Jira board ID (required for cfd + time-in-status)'),
    new Option('--format <fmt>', 'output format override').choices(['json', 'table', 'csv']),
    new Option('--json', 'shorthand for --format json'),
    new Option('--table', 'shorthand for --format table'),
    new Option('--csv', 'shorthand for --format csv'),
  ];
}

/** Resolves `--json` / `--table` / `--csv` boolean shorthands into an explicit
 *  `--format` value. Later in the precedence chain than an explicit `--format`
 *  so `--format json --table` still renders as a table (explicit wins).
 *
 *  Exported for tests; also called from the server-side `register.ts` adapter. */
export function resolveFormatShorthand(
  opts: Record<string, unknown>,
): 'json' | 'table' | 'csv' | undefined {
  if (typeof opts.format === 'string') return opts.format as 'json' | 'table' | 'csv';
  if (opts.json) return 'json';
  if (opts.table) return 'table';
  if (opts.csv) return 'csv';
  return undefined;
}

export interface GlobalFlags {
  db?: string;
  config?: string;
}

/**
 * The testable heart of `dev-metrics get <metric>`. Takes already-resolved
 * RunOptions + parsed commander flags, runs the dispatch entry, formats, and
 * writes to stdout. Throws UsageError for unknown metrics.
 */
export async function runGet(
  metricId: string,
  cmdOpts: Record<string, unknown>,
  runOpts: RunOptions,
): Promise<void> {
  await runCommand(runOpts, async (ctx) => {
    const entry = resolveDispatch(metricId);
    if (!entry) {
      throw new UsageError(`Unknown metric: ${metricId}. Run \`dev-metrics list\` to see options.`);
    }

    const scope = parseCliFilters(cmdOpts as never, ctx.env);
    const result = await entry.run(ctx.db, scope, ctx.config);

    if (ctx.format === 'json') {
      process.stdout.write(`${formatJson(result)}\n`);
      return;
    }

    const tableEnv: TableEnvelope = entry.renderTable(result);

    if (ctx.format === 'csv') {
      if (tableEnv.shape === 'distribution') {
        process.stdout.write(`${formatCsv({ shape: 'distribution', rows: tableEnv.rows })}\n`);
        return;
      }
      throw new UsageError(
        `--format csv is only supported for distribution metrics (got ${tableEnv.shape}).`,
      );
    }

    // Default: table output.
    process.stdout.write(
      `${formatTable(tableEnv, {
        color: ctx.color,
        unicode: ctx.unicode,
        stderrSink: ctx.stderr,
      })}\n`,
    );
  });
}

export function registerGetCommand(
  program: Command,
  resolveRunOpts: (globals: GlobalFlags, cmdOpts: Record<string, unknown>) => Promise<RunOptions>,
): void {
  const cmd = program
    .command('get <metric>')
    .description('Fetch a single metric (or metric group) from the local SQLite DB.')
    .addHelpText('after', '\nRun `dev-metrics list` to see every metric id that `get` accepts.');

  for (const opt of sharedFilterOptions()) cmd.addOption(opt);

  cmd.action(async (metricId: string, cmdOpts: Record<string, unknown>) => {
    const globals = program.opts<GlobalFlags>();
    const runOpts = await resolveRunOpts(globals, cmdOpts);
    await runGet(metricId, cmdOpts, runOpts);
  });

  // Surface per-metric help after `dev-metrics get <metric> --help`. Commander
  // invokes addHelpText callbacks after the generic help; we append metric
  // detail when a specific metric id was given on the command line.
  cmd.addHelpText('afterAll', () => {
    const argv = process.argv;
    const getIdx = argv.indexOf('get');
    const metricId = getIdx >= 0 ? argv[getIdx + 1] : undefined;
    if (metricId && !metricId.startsWith('-')) {
      return `\n${formatMetricHelp(metricId)}`;
    }
    return '';
  });
}
