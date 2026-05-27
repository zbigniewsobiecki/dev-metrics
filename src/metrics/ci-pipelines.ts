import { and, gte, inArray, isNotNull, lt } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { ghRepositories, ghWorkflowRuns } from '../db/schema.js';
import { type Distribution, percentiles } from './distributions.js';
import type { MetricScope } from './scope.js';
import { resolveTeamUserIds } from './team-scope.js';

export interface CiCounts {
  success: number;
  failure: number;
  cancelled: number;
  /** Any other non-null conclusion (e.g., skipped, neutral, action_required). */
  other: number;
  total: number;
}

export interface FlakySha {
  sha: string;
  repo: string;
  conclusions: string[];
  runIds: number[];
  /** Workflow names that flipped on this SHA. A SHA is flaky only when the
   *  same workflow_name produced both success and failure across attempts —
   *  mixed results across different workflows (e.g. branch-sync automation
   *  fails while the CI job passes) do not count as flakiness. */
  workflows: string[];
}

export interface CiPipelinesResult {
  counts: CiCounts;
  /** success / (success + failure + cancelled). null when denominator is 0. */
  passRate: number | null;
  duration: Distribution;
  flakyShas: FlakySha[];
  n: number;
  prereq: { ok: boolean; reason?: string };
}

export async function computeCiPipelines(db: Db, scope: MetricScope): Promise<CiPipelinesResult> {
  const repoRows = scope.repos?.length
    ? await db
        .select({ id: ghRepositories.id, fullName: ghRepositories.fullName })
        .from(ghRepositories)
        .where(inArray(ghRepositories.fullName, scope.repos))
    : await db
        .select({ id: ghRepositories.id, fullName: ghRepositories.fullName })
        .from(ghRepositories);
  const repoNameById = new Map(repoRows.map((r) => [r.id, r.fullName]));
  const repoIds = repoRows.map((r) => r.id);

  if (repoIds.length === 0) {
    return {
      counts: { success: 0, failure: 0, cancelled: 0, other: 0, total: 0 },
      passRate: null,
      duration: percentiles([]),
      flakyShas: [],
      n: 0,
      prereq: { ok: true },
    };
  }

  const teamIds = await resolveTeamUserIds(db, scope.team);
  if (teamIds && teamIds.githubUserIds.length === 0) {
    return {
      counts: { success: 0, failure: 0, cancelled: 0, other: 0, total: 0 },
      passRate: null,
      duration: percentiles([]),
      flakyShas: [],
      n: 0,
      prereq: { ok: true },
    };
  }

  const conds = [
    inArray(ghWorkflowRuns.repoId, repoIds),
    isNotNull(ghWorkflowRuns.createdAt),
    gte(ghWorkflowRuns.createdAt, scope.from),
    lt(ghWorkflowRuns.createdAt, scope.to),
  ];
  if (teamIds) conds.push(inArray(ghWorkflowRuns.triggeringActorId, teamIds.githubUserIds));

  const runs = await db
    .select({
      id: ghWorkflowRuns.id,
      repoId: ghWorkflowRuns.repoId,
      name: ghWorkflowRuns.name,
      headSha: ghWorkflowRuns.headSha,
      conclusion: ghWorkflowRuns.conclusion,
      runStartedAt: ghWorkflowRuns.runStartedAt,
      updatedAt: ghWorkflowRuns.updatedAt,
    })
    .from(ghWorkflowRuns)
    .where(and(...conds));

  // Counts
  const counts: CiCounts = { success: 0, failure: 0, cancelled: 0, other: 0, total: runs.length };
  for (const r of runs) {
    if (r.conclusion === 'success') counts.success += 1;
    else if (r.conclusion === 'failure') counts.failure += 1;
    else if (r.conclusion === 'cancelled') counts.cancelled += 1;
    else counts.other += 1;
  }
  const denom = counts.success + counts.failure + counts.cancelled;
  const passRate = denom > 0 ? counts.success / denom : null;

  // Duration distribution
  const durations: number[] = [];
  for (const r of runs) {
    if (!r.runStartedAt || !r.updatedAt) continue;
    const ms = new Date(r.updatedAt).getTime() - new Date(r.runStartedAt).getTime();
    if (ms >= 0) durations.push(ms / 1000);
  }
  const duration = percentiles(durations);

  // Flaky-SHA detection: a SHA is flagged only when the SAME workflow name
  // produced both success and failure across attempts. This avoids false
  // positives from a branch-sync automation failing while the actual CI job
  // passes, or from a deploy job failing on the same SHA a CI job succeeded on.
  interface ShaAgg {
    repoId: number;
    runs: Array<{ id: number; conclusion: string; name: string }>;
    byWorkflow: Map<string, Set<string>>; // workflow name → set of conclusions seen
  }
  const bySha = new Map<string, ShaAgg>();
  for (const r of runs) {
    if (!r.headSha || !r.conclusion) continue;
    const wfName = r.name ?? '(unnamed)';
    const entry = bySha.get(r.headSha) ?? {
      repoId: r.repoId,
      runs: [],
      byWorkflow: new Map<string, Set<string>>(),
    };
    entry.runs.push({ id: r.id, conclusion: r.conclusion, name: wfName });
    const seen = entry.byWorkflow.get(wfName) ?? new Set<string>();
    seen.add(r.conclusion);
    entry.byWorkflow.set(wfName, seen);
    bySha.set(r.headSha, entry);
  }
  const flakyShas: FlakySha[] = [];
  for (const [sha, entry] of bySha) {
    const flakyWorkflows: string[] = [];
    for (const [wfName, concSet] of entry.byWorkflow) {
      if (concSet.has('success') && concSet.has('failure')) flakyWorkflows.push(wfName);
    }
    if (flakyWorkflows.length === 0) continue;
    // Report only the runs of the flaky workflow(s), not every run on the SHA.
    const flakyRuns = entry.runs.filter((x) => flakyWorkflows.includes(x.name));
    flakyShas.push({
      sha,
      repo: repoNameById.get(entry.repoId) ?? `repo#${entry.repoId}`,
      conclusions: Array.from(new Set(flakyRuns.map((x) => x.conclusion))),
      runIds: flakyRuns.map((x) => x.id),
      workflows: flakyWorkflows.sort(),
    });
  }
  flakyShas.sort((a, b) => b.runIds.length - a.runIds.length);

  return {
    counts,
    passRate,
    duration,
    flakyShas,
    n: runs.length,
    prereq: { ok: true },
  };
}
