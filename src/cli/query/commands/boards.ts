import type { Command } from 'commander';
import { runBoards } from '../../../query/handlers.js';
import { formatJson } from '../formatters/json.js';
import { formatTable } from '../formatters/table.js';
import { type RunOptions, runCommand } from '../run-command.js';
import type { GlobalFlags } from './get.js';

export async function runBoardsCommand(runOpts: RunOptions): Promise<void> {
  await runCommand(runOpts, async (ctx) => {
    const result = await runBoards(ctx.db);

    if (ctx.format === 'json') {
      process.stdout.write(`${formatJson(result)}\n`);
      return;
    }

    const rows = result.boards.map((b) => ({
      key: `${b.id}`,
      value: `${b.name}${b.type ? ` (${b.type})` : ''}${b.projectId ? ` [project ${b.projectId}]` : ''}`,
    }));
    process.stdout.write(
      `${formatTable(
        { shape: 'keyValue', rows },
        { color: ctx.color, unicode: ctx.unicode, stderrSink: ctx.stderr },
      )}\n`,
    );
  });
}

export function registerBoardsCommand(
  program: Command,
  resolveRunOpts: (globals: GlobalFlags, cmdOpts: Record<string, unknown>) => Promise<RunOptions>,
): void {
  program
    .command('boards')
    .description(
      'List every ingested Jira board (id, name, type) — useful for CFD / time-in-status.',
    )
    .option('--format <fmt>', 'output format override (json|table)')
    .option('--json', 'shorthand for --format json')
    .option('--table', 'shorthand for --format table')
    .action(async (cmdOpts: Record<string, unknown>) => {
      const globals = program.opts<GlobalFlags>();
      const runOpts = await resolveRunOpts(globals, cmdOpts);
      await runBoardsCommand(runOpts);
    });
}
