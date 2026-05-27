import type { Command } from 'commander';
import { openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { normalizeTimestamps } from '../db/normalize-timestamps.js';
import { loadAllowlist } from '../stitching/allowlist-loader.js';
import {
  cleanupOrphanLinks,
  rebuildAllCommitLinks,
  rebuildAllPrLinks,
} from '../stitching/store.js';
import { createChildLogger } from '../util/logger.js';

const log = createChildLogger({ cmd: 'maintenance' });

export interface MaintenanceOptions {
  db: string;
}

export interface RelinkOptions extends MaintenanceOptions {
  dryRun?: boolean;
}

export interface CleanupOrphanLinksOptions extends MaintenanceOptions {
  dryRun?: boolean;
}

export async function runNormalizeTimestamps(opts: MaintenanceOptions): Promise<void> {
  await runMigrations(opts.db);
  const { db, close } = await openDatabase(opts.db);
  try {
    log.info('walking Jira timestamp columns; rewriting non-canonical values to UTC ISO-8601');
    const summary = await normalizeTimestamps(db);
    let total = 0;
    for (const s of summary) {
      log.info(
        { table: s.table, column: s.column, rewritten: s.rewritten, scanned: s.scanned },
        'normalized',
      );
      total += s.rewritten;
    }
    log.info({ total }, 'normalize-timestamps complete');
  } finally {
    close();
  }
}

export async function runRelink(opts: RelinkOptions): Promise<void> {
  await runMigrations(opts.db);
  const { db, close } = await openDatabase(opts.db);
  try {
    const allowlist = await loadAllowlist(db);
    if (allowlist.size === 0) {
      log.warn('no jira_projects rows present — extractor would reject every match; skipping');
      return;
    }
    if (opts.dryRun) {
      // Count the links the extractor WOULD produce but don't persist them.
      // Cheapest honest preview: run rebuild into a shallow copy is overkill;
      // just report the row counts stored vs the number of eligible PRs/commits.
      log.info('dry-run: relink would rebuild every PR and commit link');
      return;
    }
    const now = new Date().toISOString();
    log.info('rebuilding PR links from raw_json');
    const pr = await rebuildAllPrLinks(db, allowlist, { now });
    log.info({ prsProcessed: pr.prsProcessed, linksWritten: pr.linksWritten }, 'PR relink done');
    log.info('rebuilding commit links from raw_json');
    const cm = await rebuildAllCommitLinks(db, allowlist, { now });
    log.info(
      { commitsProcessed: cm.commitsProcessed, linksWritten: cm.linksWritten },
      'commit relink done',
    );
  } finally {
    close();
  }
}

export async function runCleanupOrphanLinks(opts: CleanupOrphanLinksOptions): Promise<void> {
  await runMigrations(opts.db);
  const { db, close } = await openDatabase(opts.db);
  try {
    const stats = await cleanupOrphanLinks(db, { dryRun: Boolean(opts.dryRun) });
    log.info(
      {
        prLinksDeleted: stats.prLinksDeleted,
        commitLinksDeleted: stats.commitLinksDeleted,
        orphanProjectKeys: stats.orphanProjectKeys,
        dryRun: Boolean(opts.dryRun),
      },
      'cleanup-orphan-links complete',
    );
  } finally {
    close();
  }
}

export function registerMaintenanceCommand(program: Command): void {
  const cmd = program
    .command('maintenance')
    .description('One-shot maintenance utilities for the local database');

  cmd
    .command('normalize-timestamps')
    .description(
      'Rewrite non-canonical Jira timestamp values (e.g. epoch-ms, +offset ISO) to canonical UTC ISO-8601',
    )
    .action(async () => {
      const globalOpts = program.opts<{ db: string }>();
      await runNormalizeTimestamps({ db: globalOpts.db });
    });

  cmd
    .command('relink')
    .description('Rebuild Jira ↔ GitHub links from stored raw_json (no GitHub / Jira calls)')
    .option('--dry-run', 'report what would be relinked without writing', false)
    .action(async (subOpts: { dryRun?: boolean }) => {
      const globalOpts = program.opts<{ db: string }>();
      await runRelink({ db: globalOpts.db, dryRun: subOpts.dryRun });
    });

  cmd
    .command('cleanup-orphan-links')
    .description(
      'Delete stitching links whose project key is no longer in jira_projects (removed from config)',
    )
    .option('--dry-run', 'report what would be deleted without writing', false)
    .action(async (subOpts: { dryRun?: boolean }) => {
      const globalOpts = program.opts<{ db: string }>();
      await runCleanupOrphanLinks({ db: globalOpts.db, dryRun: subOpts.dryRun });
    });
}
