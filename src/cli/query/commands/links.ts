import type { Command } from 'commander';
import { jiraIssueCommitLinks, jiraIssuePrLinks } from '../../../db/schema.js';
import {
  loadCommitLinksForIssue,
  loadIssueLinksForPr,
  loadPrLinksForIssue,
} from '../../../query/handlers.js';
import { formatJson } from '../formatters/json.js';
import { formatTable } from '../formatters/table.js';
import { type RunOptions, runCommand, UsageError } from '../run-command.js';
import type { GlobalFlags } from './get.js';

const CONFIDENCE_ORDER = ['weak', 'medium', 'strong'] as const;
type Confidence = (typeof CONFIDENCE_ORDER)[number];

function isConfidence(s: unknown): s is Confidence {
  return typeof s === 'string' && (CONFIDENCE_ORDER as readonly string[]).includes(s);
}

function atLeast(confidence: string, min: Confidence): boolean {
  const idx = (CONFIDENCE_ORDER as readonly string[]).indexOf(confidence);
  const minIdx = CONFIDENCE_ORDER.indexOf(min);
  return idx >= minIdx;
}

export interface RunLinksOpts {
  issue?: string;
  pr?: string | number;
  minConfidence?: string;
  stats?: boolean;
}

export async function runLinksCommand(cmdOpts: RunLinksOpts, runOpts: RunOptions): Promise<void> {
  await runCommand(runOpts, async (ctx) => {
    const modes = [cmdOpts.issue, cmdOpts.pr, cmdOpts.stats].filter(Boolean);
    if (modes.length > 1) {
      throw new UsageError('--issue, --pr, and --stats are mutually exclusive');
    }
    if (modes.length === 0) {
      throw new UsageError('one of --issue, --pr, or --stats is required');
    }

    if (cmdOpts.minConfidence !== undefined && !isConfidence(cmdOpts.minConfidence)) {
      throw new UsageError(`--min-confidence must be one of: ${CONFIDENCE_ORDER.join(', ')}`);
    }
    const minConfidence: Confidence = isConfidence(cmdOpts.minConfidence)
      ? cmdOpts.minConfidence
      : 'medium';

    if (cmdOpts.stats) {
      const prRows = await ctx.db.select().from(jiraIssuePrLinks);
      const commitRows = await ctx.db.select().from(jiraIssueCommitLinks);
      const byConfidence: Record<string, number> = {};
      const bySource: Record<string, number> = {};
      const byProject: Record<string, number> = {};
      for (const row of [...prRows, ...commitRows]) {
        byConfidence[row.confidence] = (byConfidence[row.confidence] ?? 0) + 1;
        bySource[row.source] = (bySource[row.source] ?? 0) + 1;
        const prefix = row.issueKey.split('-')[0] ?? '';
        byProject[prefix] = (byProject[prefix] ?? 0) + 1;
      }
      const envelope = {
        data: {
          byConfidence,
          bySource,
          byProject,
          totals: { prLinks: prRows.length, commitLinks: commitRows.length },
        },
      };
      if (ctx.format === 'json') {
        process.stdout.write(`${formatJson(envelope)}\n`);
        return;
      }
      const rows = [
        ...Object.entries(byConfidence).map(([k, v]) => ({
          key: `confidence.${k}`,
          value: String(v),
        })),
        ...Object.entries(bySource).map(([k, v]) => ({ key: `source.${k}`, value: String(v) })),
        ...Object.entries(byProject).map(([k, v]) => ({ key: `project.${k}`, value: String(v) })),
      ];
      process.stdout.write(
        `${formatTable(
          { shape: 'keyValue', rows },
          { color: ctx.color, unicode: ctx.unicode, stderrSink: ctx.stderr },
        )}\n`,
      );
      return;
    }

    if (cmdOpts.issue) {
      const prLinks = (await loadPrLinksForIssue(ctx.db, cmdOpts.issue)).filter((l) =>
        atLeast(l.confidence, minConfidence),
      );
      const commitLinks = (await loadCommitLinksForIssue(ctx.db, cmdOpts.issue)).filter((l) =>
        atLeast(l.confidence, minConfidence),
      );
      const envelope = {
        data: { issueKey: cmdOpts.issue, prs: prLinks, commits: commitLinks },
        meta: { minConfidence },
      };
      if (ctx.format === 'json') {
        process.stdout.write(`${formatJson(envelope)}\n`);
        return;
      }
      process.stdout.write(
        `${formatTable(
          {
            shape: 'keyValue',
            rows: [
              { key: 'issue', value: cmdOpts.issue },
              { key: 'linked PRs', value: String(prLinks.length) },
              { key: 'linked commits', value: String(commitLinks.length) },
            ],
          },
          { color: ctx.color, unicode: ctx.unicode, stderrSink: ctx.stderr },
        )}\n`,
      );
      return;
    }

    // --pr branch
    const prIdNum = Number(cmdOpts.pr);
    if (!Number.isFinite(prIdNum) || prIdNum <= 0) {
      throw new UsageError(`--pr must be a positive integer: got ${cmdOpts.pr}`);
    }
    const issues = (await loadIssueLinksForPr(ctx.db, prIdNum)).filter((l) =>
      atLeast(l.confidence, minConfidence),
    );
    const envelope = {
      data: { prId: prIdNum, issues },
      meta: { minConfidence },
    };
    if (ctx.format === 'json') {
      process.stdout.write(`${formatJson(envelope)}\n`);
      return;
    }
    process.stdout.write(
      `${formatTable(
        {
          shape: 'keyValue',
          rows: [
            { key: 'pr', value: String(prIdNum) },
            { key: 'linked issues', value: String(issues.length) },
          ],
        },
        { color: ctx.color, unicode: ctx.unicode, stderrSink: ctx.stderr },
      )}\n`,
    );
  });
}

export function registerLinksCommand(
  program: Command,
  resolveRunOpts: (globals: GlobalFlags, cmdOpts: Record<string, unknown>) => Promise<RunOptions>,
): void {
  program
    .command('links')
    .description(
      'Query Jira ↔ GitHub stitching: --issue <key> or --pr <id> (or --stats for aggregates).',
    )
    .option('--issue <key>', 'Jira issue key (e.g. ACME-123) — show its linked PRs + commits')
    .option('--pr <id>', 'GitHub PR id — show its linked Jira issues')
    .option('--stats', 'emit aggregate counts by confidence / source / project')
    .option(
      '--min-confidence <tier>',
      'filter to links at >= tier (strong|medium|weak); default: medium',
    )
    .option('--format <fmt>', 'output format override (json|table)')
    .option('--json', 'shorthand for --format json')
    .option('--table', 'shorthand for --format table')
    .action(async (cmdOpts: Record<string, unknown>) => {
      const globals = program.opts<GlobalFlags>();
      const runOpts = await resolveRunOpts(globals, cmdOpts);
      await runLinksCommand(cmdOpts as RunLinksOpts, runOpts);
    });
}
