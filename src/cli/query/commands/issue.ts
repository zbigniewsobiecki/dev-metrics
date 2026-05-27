import type { Command } from 'commander';
import { loadIssueDetail } from '../../../query/handlers.js';
import { formatJson } from '../formatters/json.js';
import { formatTable } from '../formatters/table.js';
import { type RunOptions, runCommand, UsageError } from '../run-command.js';
import type { GlobalFlags } from './get.js';

// Loose Jira key validation: PROJ-123 / ACME-4567 / etc.
const KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;

export async function runIssueCommand(keyRaw: string, runOpts: RunOptions): Promise<void> {
  await runCommand(runOpts, async (ctx) => {
    if (!KEY_RE.test(keyRaw)) {
      throw new UsageError(`Invalid issue key: ${keyRaw}. Expected format like ACME-123.`);
    }
    const detail = await loadIssueDetail(ctx.db, keyRaw);
    if (!detail) {
      ctx.stderr(`No issue found with key ${keyRaw}`);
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
            { key: 'key', value: detail.issue.key },
            { key: 'status', value: detail.issue.statusName ?? '' },
            { key: 'issuetype', value: detail.issue.issuetype ?? '' },
            { key: 'priority', value: detail.issue.priority ?? '' },
            { key: 'created', value: detail.issue.created },
            { key: 'updated', value: detail.issue.updated },
            { key: 'resolved', value: detail.issue.resolutiondate ?? '' },
            { key: 'changelog', value: String(detail.changelog.length) },
            { key: 'linked PRs', value: String(detail.links.prs.length) },
            { key: 'linked commits', value: String(detail.links.commits.length) },
          ],
        },
        { color: ctx.color, unicode: ctx.unicode, stderrSink: ctx.stderr },
      )}\n`,
    );
    for (const link of detail.links.prs) {
      const primary = link.isPrimary ? ' (primary)' : '';
      process.stdout.write(`  PR #${link.prId}  [${link.source}/${link.confidence}]${primary}\n`);
    }
    for (const link of detail.links.commits) {
      process.stdout.write(
        `  commit ${link.commitSha.slice(0, 10)}  [${link.source}/${link.confidence}]\n`,
      );
    }
  });
}

export function registerIssueCommand(
  program: Command,
  resolveRunOpts: (globals: GlobalFlags, cmdOpts: Record<string, unknown>) => Promise<RunOptions>,
): void {
  program
    .command('issue <key>')
    .description('Drill-through: fetch the full issue detail + changelog for a Jira key.')
    .option('--format <fmt>', 'output format override (json|table)')
    .option('--json', 'shorthand for --format json')
    .option('--table', 'shorthand for --format table')
    .action(async (key: string, cmdOpts: Record<string, unknown>) => {
      const globals = program.opts<GlobalFlags>();
      const runOpts = await resolveRunOpts(globals, cmdOpts);
      await runIssueCommand(key, runOpts);
    });
}
