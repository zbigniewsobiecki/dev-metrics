import type { Command } from 'commander';
import { loadConfig } from '../../config/load.js';
import { registerBoardsCommand } from './commands/boards.js';
import { registerCatalogCommand } from './commands/catalog.js';
import { type GlobalFlags, registerGetCommand, resolveFormatShorthand } from './commands/get.js';
import { registerIssueCommand } from './commands/issue.js';
import { registerLinksCommand } from './commands/links.js';
import { registerListCommand } from './commands/list.js';
import { registerPrCommand } from './commands/pr.js';
import { registerScopeCommand } from './commands/scope.js';
import { registerTrendCommand } from './commands/trend.js';
import type { OutputFormat } from './output-target.js';
import type { RunOptions } from './run-command.js';

/** Resolve RunOptions from commander globals + per-command opts. Exposed for tests. */
export async function buildRunOptions(
  globals: GlobalFlags,
  cmdOpts: Record<string, unknown>,
): Promise<RunOptions> {
  const dbPath = globals.db ?? process.env.DEV_METRICS_DB ?? './dev-metrics.db';
  const configPath =
    globals.config ?? process.env.DEV_METRICS_CONFIG ?? './dev-metrics.config.yaml';
  const config = await loadConfig(configPath);
  const explicitFormat = resolveFormatShorthand(cmdOpts) as OutputFormat | undefined;
  return {
    dbPath,
    config,
    env: process.env,
    tty: Boolean(process.stdout.isTTY),
    noColor: Boolean(process.env.NO_COLOR),
    explicitFormat,
  };
}

/**
 * Registers the eight query subcommands on the given commander program.
 * Order matters only for --help output; we go discover → drill-through → meta.
 */
export function registerQueryCommands(program: Command): void {
  registerListCommand(program);
  registerGetCommand(program, buildRunOptions);
  registerTrendCommand(program, buildRunOptions);
  registerPrCommand(program, buildRunOptions);
  registerIssueCommand(program, buildRunOptions);
  registerLinksCommand(program, buildRunOptions);
  registerScopeCommand(program, buildRunOptions);
  registerBoardsCommand(program, buildRunOptions);
  registerCatalogCommand(program);
}
