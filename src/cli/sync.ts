import type { Command } from 'commander';
import { sql } from 'drizzle-orm';
import { loadConfig } from '../config/load.js';
import { type CredentialStore, createCredentialStore } from '../credentials/keyring.js';
import { openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { pruneBefore } from '../db/prune.js';
import { syncWatermarks } from '../db/schema.js';
import type { SyncSummary as GhSyncSummary } from '../github/sync.js';
import type { JiraSyncSummary } from '../jira/sync.js';
import { syncAll } from '../sync/orchestrator.js';
import { seedTeams } from '../sync/seed-teams.js';
import { createChildLogger } from '../util/logger.js';
import { ConsoleProgressSink } from '../util/progress.js';
import { oneYearAgoIso, type TimeWindow } from '../util/window.js';

const log = createChildLogger({ cmd: 'sync' });

export type SyncSource = 'all' | 'github' | 'jira';

export interface SyncOptions {
  from?: string;
  to?: string;
  repos?: string[];
  jiraProjects?: string[];
  source: SyncSource;
  fullResync?: boolean;
  pruneBefore?: string;
  db: string;
  config: string;
  credentialStore?: CredentialStore;
}

export interface SyncResult {
  github?: GhSyncSummary[];
  jira?: JiraSyncSummary[];
  /**
   * GitHub↔Jira email-based user-mapping auto-match summary, populated when
   * `runAutoMatch` ran inside the orchestrator (i.e., always after a normal sync).
   */
  userMapping?: { matched: number; skipped: number };
  errors: string[];
}

/**
 * Normalize a user-provided date string to a full ISO 8601 UTC timestamp.
 * Accepts either `YYYY-MM-DD` (start-of-day, or end-of-day if `endOfDay`) or a full ISO string.
 */
function normalizeIsoDate(input: string, endOfDay = false): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(input)) {
    return endOfDay ? `${input}T23:59:59.000Z` : `${input}T00:00:00.000Z`;
  }
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`invalid date: ${input}`);
  }
  return d.toISOString();
}

export async function runSync(opts: SyncOptions): Promise<SyncResult> {
  const result: SyncResult = { errors: [] };
  await runMigrations(opts.db);
  const { db, close } = await openDatabase(opts.db);
  try {
    // --prune-before is a one-shot maintenance op; perform it and return.
    if (opts.pruneBefore) {
      const cutoff = normalizeIsoDate(opts.pruneBefore);
      log.info({ cutoff }, 'pruning rows older than cutoff');
      const summary = await pruneBefore(db, cutoff);
      for (const s of summary) {
        log.info({ table: s.table, deleted: s.deleted }, 'pruned');
      }
      const total = summary.reduce((a, b) => a + b.deleted, 0);
      log.info({ total }, 'prune complete');
      return result;
    }

    const cfg = await loadConfig(opts.config);
    const store = opts.credentialStore ?? createCredentialStore();
    const progress = new ConsoleProgressSink();

    // Build the TimeWindow once. If --from is missing AND no prior sync ever ran,
    // default to 1 year back so first runs are bounded.
    const watermarkCounts = await db.select({ count: sql<number>`count(*)` }).from(syncWatermarks);
    const anyWatermark = watermarkCounts[0]?.count ?? 0;
    const fromInput = opts.from ?? (anyWatermark === 0 ? oneYearAgoIso() : null);
    if (!opts.from && anyWatermark === 0) {
      log.info({ from: fromInput }, 'no prior sync detected — defaulting --from to 1 year back');
    }
    const window: TimeWindow = {
      from: fromInput ? normalizeIsoDate(fromInput) : null,
      to: opts.to ? normalizeIsoDate(opts.to, true) : null,
      fullResync: Boolean(opts.fullResync),
    };
    log.info({ window }, 'effective sync window');
    if (anyWatermark > 0 && !opts.fullResync) {
      log.info(
        'incremental sync — per-resource watermarks (max(--from, watermark)) take precedence; pass --full-resync to override',
      );
    }

    // Run GitHub + Jira concurrently via the orchestrator. Safe because:
    //   - disjoint table writes (gh_* vs jira_*)
    //   - disjoint sync_watermarks resource_kinds (gh_* vs jira_*)
    //   - better-sqlite3 is sync-per-call so awaits serialize at the driver
    //   - neither ingest path uses explicit BEGIN/COMMIT
    // The orchestrator also runs `runAutoMatch` (GitHub↔Jira user-mapping)
    // after both finish — that step would otherwise be silently skipped.
    const orch = await syncAll(
      db,
      store,
      {
        repos: opts.repos ?? cfg.github?.repos ?? [],
        jiraProjects: opts.jiraProjects ?? cfg.jira?.projects ?? [],
        window,
      },
      { source: opts.source, cfg, progress },
    );
    result.github = orch.github;
    result.jira = orch.jira;
    result.userMapping = orch.userMapping;
    result.errors.push(...orch.errors);

    if (result.userMapping) {
      log.info(result.userMapping, 'github↔jira user-mapping auto-match');
    }

    // Re-materialize teams AFTER both syncs and after auto-match. On a fresh DB
    // this is the only ordering that resolves members in one invocation:
    // users + jira_users land first, then user_mapping (via runAutoMatch in
    // syncAll), then team_members can be built from any of those identifier
    // sources. Transactional via BEGIN/COMMIT per team — must not race the
    // parallel section above.
    if (cfg.teams && cfg.teams.length > 0) {
      const teamSummary = await seedTeams(db, cfg);
      log.info(teamSummary, 'teams seeded from config');
    }

    log.info(
      {
        errors: result.errors.length,
        github: result.github?.length,
        jira: result.jira?.length,
        userMapping: result.userMapping,
      },
      'sync complete',
    );
    return result;
  } finally {
    close();
  }
}

export function registerSyncCommand(program: Command): void {
  program
    .command('sync')
    .description('Pull GitHub + Jira data into the local SQLite DB')
    .option('--from <date>', 'start of the sync window (YYYY-MM-DD or ISO8601)')
    .option('--to <date>', 'end of the sync window (YYYY-MM-DD or ISO8601)')
    .option('--repos <repos>', 'comma-separated list of owner/repo', (v: string) => v.split(','))
    .option(
      '--jira-projects <projects>',
      'comma-separated list of Jira project keys',
      (v: string) => v.split(','),
    )
    .option('--source <source>', 'all | github | jira', 'all')
    .option(
      '--full-resync',
      'ignore watermarks and re-fetch everything (still bounded by --from/--to)',
    )
    .option(
      '--prune-before <date>',
      'maintenance: delete rows older than <date> from time-bounded tables and exit (no sync)',
    )
    .action(
      async (opts: {
        from?: string;
        to?: string;
        repos?: string[];
        jiraProjects?: string[];
        source: SyncSource;
        fullResync?: boolean;
        pruneBefore?: string;
      }) => {
        const globalOpts = program.opts<{ db: string; config: string }>();
        const r = await runSync({ ...opts, db: globalOpts.db, config: globalOpts.config });
        if (r.errors.length > 0) {
          process.exitCode = 1;
          for (const e of r.errors) log.error({ err: e }, 'sync error');
        }
      },
    );
}
