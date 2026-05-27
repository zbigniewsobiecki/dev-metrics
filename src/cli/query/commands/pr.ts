import type { Command } from 'commander';
import { loadPullRequestDetail } from '../../../query/handlers.js';
import { formatJson } from '../formatters/json.js';
import { formatTable } from '../formatters/table.js';
import { type RunOptions, runCommand, UsageError } from '../run-command.js';
import type { GlobalFlags } from './get.js';

export async function runPrCommand(prIdRaw: string, runOpts: RunOptions): Promise<void> {
  await runCommand(runOpts, async (ctx) => {
    const id = Number(prIdRaw);
    if (!Number.isFinite(id) || id <= 0) {
      throw new UsageError(`Invalid PR id: ${prIdRaw}`);
    }
    const detail = await loadPullRequestDetail(ctx.db, id);
    if (!detail) {
      ctx.stderr(`No PR found with id ${id}`);
      process.exitCode = 2;
      return;
    }

    if (ctx.format === 'json') {
      process.stdout.write(`${formatJson(detail)}\n`);
      return;
    }

    process.stdout.write(
      `${formatTable(
        {
          shape: 'keyValue',
          rows: [
            { key: 'number', value: String(detail.pr.number) },
            { key: 'title', value: detail.pr.title },
            { key: 'state', value: detail.pr.state },
            { key: 'merged', value: String(detail.pr.merged) },
            { key: 'mergedAt', value: detail.pr.mergedAt ?? '' },
            { key: 'createdAt', value: detail.pr.createdAt },
            { key: 'reviews', value: String(detail.reviews.length) },
            { key: 'reviewComments', value: String(detail.reviewComments.length) },
            { key: 'issueComments', value: String(detail.issueComments.length) },
            { key: 'timeline', value: String(detail.timeline.length) },
            { key: 'commits', value: String(detail.commits.length) },
            { key: 'linked issues', value: String(detail.links.issues.length) },
          ],
        },
        { color: ctx.color, unicode: ctx.unicode, stderrSink: ctx.stderr },
      )}\n`,
    );
    for (const link of detail.links.issues) {
      const primary = link.isPrimary ? ' (primary)' : '';
      process.stdout.write(`  ${link.issueKey}  [${link.source}/${link.confidence}]${primary}\n`);
    }
  });
}

export function registerPrCommand(
  program: Command,
  resolveRunOpts: (globals: GlobalFlags, cmdOpts: Record<string, unknown>) => Promise<RunOptions>,
): void {
  program
    .command('pr <id>')
    .description('Drill-through: fetch the full PR detail (reviews/comments/timeline/commits).')
    .option('--format <fmt>', 'output format override (json|table)')
    .option('--json', 'shorthand for --format json')
    .option('--table', 'shorthand for --format table')
    .action(async (prId: string, cmdOpts: Record<string, unknown>) => {
      const globals = program.opts<GlobalFlags>();
      const runOpts = await resolveRunOpts(globals, cmdOpts);
      await runPrCommand(prId, runOpts);
    });
}
