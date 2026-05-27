import type { Command } from 'commander';
import { Option } from 'commander';
import { runTrend, type TrendPercentile } from '../../../query/handlers.js';
import { parseCliFilters } from '../filters.js';
import { formatJson } from '../formatters/json.js';
import { formatTable } from '../formatters/table.js';
import { type RunOptions, runCommand, UsageError } from '../run-command.js';
import { type GlobalFlags, sharedFilterOptions } from './get.js';

const VALID_PERCENTILES: TrendPercentile[] = ['p50', 'p75', 'p85', 'p95'];

export async function runTrendCommand(
  metricId: string,
  cmdOpts: Record<string, unknown>,
  runOpts: RunOptions,
): Promise<void> {
  await runCommand(runOpts, async (ctx) => {
    const percentile = cmdOpts.percentile as string | undefined;
    if (percentile && !VALID_PERCENTILES.includes(percentile as TrendPercentile)) {
      throw new UsageError(`Invalid --percentile: ${percentile}. Valid: p50, p75, p85, p95.`);
    }
    const weeksRaw = cmdOpts.weeks as string | number | undefined;
    const weeks = weeksRaw !== undefined ? Number(weeksRaw) : undefined;
    if (weeks !== undefined && (!Number.isFinite(weeks) || weeks <= 0)) {
      throw new UsageError(`Invalid --weeks: ${weeksRaw}. Must be a positive integer.`);
    }

    const scope = parseCliFilters(cmdOpts as never, ctx.env);
    let result: Awaited<ReturnType<typeof runTrend>>;
    try {
      result = await runTrend(ctx.db, scope, ctx.config, {
        metric: metricId,
        percentile: percentile as TrendPercentile | undefined,
        weeks,
      });
    } catch (e) {
      // runTrend throws for "no dispatch registered" / "percentile not supported".
      // Translate those to UsageError so the exit code is 2.
      const msg = (e as Error).message;
      if (/no trend dispatch|not supported/.test(msg)) {
        throw new UsageError(msg);
      }
      throw e;
    }

    if (ctx.format === 'json') {
      process.stdout.write(`${formatJson(result)}\n`);
      return;
    }

    process.stdout.write(
      `${formatTable(
        {
          shape: 'trend',
          rows: result.data.series.map((p) => ({ weekStart: p.weekStart, value: p.value })),
        },
        {
          color: ctx.color,
          unicode: ctx.unicode,
          stderrSink: ctx.stderr,
        },
      )}\n`,
    );
  });
}

export function registerTrendCommand(
  program: Command,
  resolveRunOpts: (globals: GlobalFlags, cmdOpts: Record<string, unknown>) => Promise<RunOptions>,
): void {
  const cmd = program
    .command('trend <metric>')
    .description('12-week trend (default) for a metric that supports on-demand trend computation.');

  for (const opt of sharedFilterOptions()) cmd.addOption(opt);
  cmd.addOption(new Option('--percentile <p>', 'percentile (p50|p75|p85|p95)').default('p50'));
  cmd.addOption(new Option('--weeks <n>', 'number of weeks (1..52)').default('12'));

  cmd.action(async (metricId: string, cmdOpts: Record<string, unknown>) => {
    const globals = program.opts<GlobalFlags>();
    const runOpts = await resolveRunOpts(globals, cmdOpts);
    await runTrendCommand(metricId, cmdOpts, runOpts);
  });
}
