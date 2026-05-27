import type { Command } from 'commander';
import { runCatalog } from '../../../query/handlers.js';
import { formatJson } from '../formatters/json.js';

/**
 * `dev-metrics catalog` — raw registry dump matching `/api/metrics/catalog`.
 *
 * Unlike `list`, this is the unformatted catalog envelope for scripting use.
 * No DB needed. Always emits JSON (the registry has no meaningful tabular
 * shape beyond what `list` already provides).
 */
export function runCatalogCommand(): void {
  process.stdout.write(`${formatJson(runCatalog())}\n`);
}

export function registerCatalogCommand(program: Command): void {
  program
    .command('catalog')
    .description('Emit the raw metric registry as JSON (same shape as /api/metrics/catalog).')
    .action(() => {
      runCatalogCommand();
    });
}
