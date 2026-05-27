import type { Command } from 'commander';
import { runScopeSummary } from '../../../query/handlers.js';
import { parseCliFilters } from '../filters.js';
import { formatJson } from '../formatters/json.js';
import { formatTable } from '../formatters/table.js';
import { type RunOptions, runCommand } from '../run-command.js';
import { type GlobalFlags, sharedFilterOptions } from './get.js';

export async function runScopeCommand(
  cmdOpts: Record<string, unknown>,
  runOpts: RunOptions,
): Promise<void> {
  await runCommand(runOpts, async (ctx) => {
    const scope = parseCliFilters(cmdOpts as never, ctx.env);
    const result = await runScopeSummary(ctx.db, scope);

    if (ctx.format === 'json') {
      process.stdout.write(`${formatJson(result)}\n`);
      return;
    }

    const rows = Object.entries(result.data).map(([key, value]) => ({
      key,
      value: Array.isArray(value) ? value.join(', ') : String(value),
    }));
    process.stdout.write(
      `${formatTable(
        { shape: 'keyValue', rows },
        { color: ctx.color, unicode: ctx.unicode, stderrSink: ctx.stderr },
      )}\n`,
    );
  });
}

export function registerScopeCommand(
  program: Command,
  resolveRunOpts: (globals: GlobalFlags, cmdOpts: Record<string, unknown>) => Promise<RunOptions>,
): void {
  const cmd = program
    .command('scope')
    .description('Show what is actually in the DB for a given filter scope.');
  for (const opt of sharedFilterOptions()) cmd.addOption(opt);
  cmd.action(async (cmdOpts: Record<string, unknown>) => {
    const globals = program.opts<GlobalFlags>();
    const runOpts = await resolveRunOpts(globals, cmdOpts);
    await runScopeCommand(cmdOpts, runOpts);
  });
}
