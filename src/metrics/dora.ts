import { and, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import type { Config } from '../config/schema.js';
import type { Db } from '../db/client.js';
import { ghCommits, ghPrCommits, ghPullRequests, ghRepositories } from '../db/schema.js';
import { type DeploySource, resolveDeployEvents } from './deploy-signal.js';
import { type Distribution, percentiles } from './distributions.js';
import type { MetricScope } from './scope.js';

export interface DoraPerRepoResult {
  repo: string;
  source: DeploySource;
  df: { totalDeploys: number; perWeek: Array<{ week: string; count: number }> };
  lt: Distribution;
  cfr: { value: number | null; failures: number; total: number };
  mttr: Distribution;
  prereq: { ok: boolean; reason?: string };
}

export interface DoraResult {
  perRepo: DoraPerRepoResult[];
  aggregate: {
    df: { totalDeploys: number };
    lt: Distribution;
    cfr: { value: number | null; failures: number; total: number };
    mttr: Distribution;
    /** Set when the metric cannot be computed for the requested scope (e.g., team filter on repo-level metric). */
    prereq?: { ok: boolean; reason?: string };
  };
}

function isoWeek(d: Date): string {
  const dt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const w = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(w).padStart(2, '0')}`;
}

export async function computeDora(db: Db, scope: MetricScope, cfg?: Config): Promise<DoraResult> {
  // DORA metrics are repo-level — there's no honest user dimension on Deployment
  // Frequency or MTTR (a deployment is the team's, not an individual's). When a
  // team filter is set, return empty per-repo entries with a prereq:false envelope
  // rather than silently ignoring the filter. The aggregate also carries a
  // prereq so the UI can show a single banner regardless of repo selection.
  if (scope.team) {
    const reason =
      'DORA metrics are repo-level and cannot be honestly scoped to a team — a deployment is the team’s, not an individual’s.';
    return {
      perRepo: (scope.repos ?? []).map((repo) => emptyDoraResult(repo, { ok: false, reason })),
      aggregate: {
        df: { totalDeploys: 0 },
        lt: percentiles([]),
        cfr: { value: null, failures: 0, total: 0 },
        mttr: percentiles([]),
        prereq: { ok: false, reason },
      },
    };
  }

  const repos = scope.repos?.length
    ? scope.repos
    : (await db.select({ fullName: ghRepositories.fullName }).from(ghRepositories)).map(
        (r) => r.fullName,
      );
  const perRepo: DoraPerRepoResult[] = [];
  const ltGlobal: number[] = [];
  const mttrGlobal: number[] = [];
  let dfTotal = 0;
  let cfrFailures = 0;
  let cfrTotal = 0;

  for (const repoFullName of repos) {
    const res = await resolveDeployEvents(
      db,
      { repoFullName, from: scope.from, to: scope.to },
      cfg,
    );
    const [repoRow] = await db
      .select({ id: ghRepositories.id })
      .from(ghRepositories)
      .where(eq(ghRepositories.fullName, repoFullName))
      .limit(1);
    if (!repoRow) {
      perRepo.push(emptyDoraResult(repoFullName, { ok: false, reason: 'repo not synced' }));
      continue;
    }

    if (res.events.length === 0) {
      perRepo.push(
        emptyDoraResult(repoFullName, { ok: false, reason: res.reason ?? 'no deploy events' }),
      );
      continue;
    }

    // DF — bucket by ISO week
    const weekBuckets = new Map<string, number>();
    for (const e of res.events) {
      const w = isoWeek(new Date(e.ts));
      weekBuckets.set(w, (weekBuckets.get(w) ?? 0) + 1);
    }
    const perWeek = [...weekBuckets.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([week, count]) => ({ week, count }));

    // LT — find first-commit authored_at for each deploy's SHA via PR lookup
    const ltSeconds: number[] = [];
    for (const event of res.events) {
      // Find a merged PR whose head_sha or merge_commit_sha matches this deploy's SHA.
      const [pr] = await db
        .select({ id: ghPullRequests.id })
        .from(ghPullRequests)
        .where(
          and(
            eq(ghPullRequests.repoId, repoRow.id),
            eq(ghPullRequests.merged, true),
            sql`(${ghPullRequests.headSha} = ${event.sha} OR ${ghPullRequests.mergeCommitSha} = ${event.sha})`,
          ),
        )
        .limit(1);
      if (!pr) continue;
      const firstCommitRow = await db
        .select({ authored: ghCommits.authoredAt })
        .from(ghPrCommits)
        .innerJoin(ghCommits, eq(ghPrCommits.sha, ghCommits.sha))
        .where(eq(ghPrCommits.prId, pr.id))
        .orderBy(ghCommits.authoredAt)
        .limit(1);
      const first = firstCommitRow[0]?.authored;
      if (!first) continue;
      const seconds = (new Date(event.ts).getTime() - new Date(first).getTime()) / 1000;
      if (seconds >= 0) ltSeconds.push(seconds);
    }
    const ltDist = percentiles(ltSeconds);

    // CFR — revert PRs whose title starts with "Revert " count as failures
    const revertRows = await db
      .select({ count: sql<number>`count(*)` })
      .from(ghPullRequests)
      .where(
        and(
          eq(ghPullRequests.repoId, repoRow.id),
          eq(ghPullRequests.merged, true),
          isNotNull(ghPullRequests.mergedAt),
          gte(ghPullRequests.mergedAt, scope.from),
          lt(ghPullRequests.mergedAt, scope.to),
          sql`lower(${ghPullRequests.title}) like 'revert %'`,
        ),
      );
    const reverts = revertRows[0]?.count ?? 0;
    cfrFailures += reverts;
    const totalForRepo = res.events.length;
    cfrTotal += totalForRepo;

    // MTTR — time from each revert's matching failed PR to the revert merged_at
    // Simplified: for each revert, find the nearest prior merge with same repo and subtract.
    const reverts2 = await db
      .select({ mergedAt: ghPullRequests.mergedAt, title: ghPullRequests.title })
      .from(ghPullRequests)
      .where(
        and(
          eq(ghPullRequests.repoId, repoRow.id),
          eq(ghPullRequests.merged, true),
          isNotNull(ghPullRequests.mergedAt),
          gte(ghPullRequests.mergedAt, scope.from),
          lt(ghPullRequests.mergedAt, scope.to),
          sql`lower(${ghPullRequests.title}) like 'revert %'`,
        ),
      )
      .orderBy(ghPullRequests.mergedAt);

    const mttrSeconds: number[] = [];
    for (const r of reverts2) {
      if (!r.mergedAt) continue;
      // Find the nearest prior merged PR in the same repo.
      const [prior] = await db
        .select({ mergedAt: ghPullRequests.mergedAt })
        .from(ghPullRequests)
        .where(
          and(
            eq(ghPullRequests.repoId, repoRow.id),
            eq(ghPullRequests.merged, true),
            isNotNull(ghPullRequests.mergedAt),
            lt(ghPullRequests.mergedAt, r.mergedAt),
            sql`lower(${ghPullRequests.title}) not like 'revert %'`,
          ),
        )
        .orderBy(sql`${ghPullRequests.mergedAt} DESC`)
        .limit(1);
      if (prior?.mergedAt) {
        const seconds =
          (new Date(r.mergedAt).getTime() - new Date(prior.mergedAt).getTime()) / 1000;
        if (seconds >= 0) mttrSeconds.push(seconds);
      }
    }
    const mttrDist = percentiles(mttrSeconds);

    dfTotal += totalForRepo;
    ltGlobal.push(...ltSeconds);
    mttrGlobal.push(...mttrSeconds);

    perRepo.push({
      repo: repoFullName,
      source: res.source,
      df: { totalDeploys: totalForRepo, perWeek },
      lt: ltDist,
      cfr: {
        total: totalForRepo,
        failures: reverts,
        value: totalForRepo > 0 ? reverts / totalForRepo : null,
      },
      mttr: mttrDist,
      prereq: { ok: true },
    });
  }

  const ltAgg = percentiles(ltGlobal);
  const mttrAgg = percentiles(mttrGlobal);
  return {
    perRepo,
    aggregate: {
      df: { totalDeploys: dfTotal },
      lt: ltAgg,
      cfr: {
        total: cfrTotal,
        failures: cfrFailures,
        value: cfrTotal > 0 ? cfrFailures / cfrTotal : null,
      },
      mttr: mttrAgg,
    },
  };
}

function emptyDoraResult(
  repo: string,
  prereq: { ok: boolean; reason?: string },
): DoraPerRepoResult {
  return {
    repo,
    source: 'none',
    df: { totalDeploys: 0, perWeek: [] },
    lt: percentiles([]),
    cfr: { value: null, failures: 0, total: 0 },
    mttr: percentiles([]),
    prereq,
  };
}

// tiny re-exports to keep consumers happy without re-importing drizzle
export { eq, gte, inArray, sql };
