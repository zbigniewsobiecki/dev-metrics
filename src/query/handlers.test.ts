import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Config } from '../config/schema.js';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import {
  ghPullRequests,
  ghRepositories,
  ghReviews,
  jiraBoards,
  jiraIssueChangelog,
  jiraIssues,
  jiraProjects,
} from '../db/schema.js';
import {
  loadIssueDetail,
  loadPullRequestDetail,
  runBoards,
  runBottlenecks,
  runCatalog,
  runCfd,
  runCiPipelines,
  runCycleTimeByType,
  runDora,
  runFlow,
  runForcePush,
  runHotspots,
  runOutliers,
  runPrCycle,
  runQuality,
  runReviewHealth,
  runReviewIterations,
  runScopeSummary,
  runSprints,
  runTimeInStatus,
  runTrend,
} from './handlers.js';

let h: DatabaseHandle;

const config: Config = {
  filters: { excludeBots: true },
  teams: [],
  deploy: [],
  flow: { columnRoles: [] },
};
const scope = {
  from: '2026-01-01T00:00:00.000Z',
  to: '2026-12-31T00:00:00.000Z',
};

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-handlers-'));
  await runMigrations(join(dir, 't.db'));
  h = await openDatabase(join(dir, 't.db'));
  await h.db.insert(ghRepositories).values({
    id: 1,
    fullName: 'a/b',
    ownerLogin: 'a',
    defaultBranch: 'main',
    rawJson: '{}',
  });
  await h.db.insert(jiraProjects).values({ id: 'P1', key: 'P1', name: 'P1', rawJson: '{}' });
});
afterEach(() => h.close());

describe('runCatalog', () => {
  it('returns the METRICS registry without touching the DB', () => {
    const r = runCatalog();
    expect(r.metrics).toBeDefined();
    expect(Object.keys(r.metrics).length).toBeGreaterThan(20);
    expect(r.metrics.dora_df).toBeDefined();
  });
});

describe('runDora', () => {
  it('returns { data, meta } with 4 envelopes threading sampleN', async () => {
    const r = await runDora(h.db, scope, config);
    expect(r.data).toBeDefined();
    expect(r.meta.df.metric).toBe('dora_df');
    expect(r.meta.lt.metric).toBe('dora_lt');
    expect(r.meta.cfr.metric).toBe('dora_cfr');
    expect(r.meta.mttr.metric).toBe('dora_mttr');
    expect(r.meta.df.sampleN).toBe(r.data.aggregate.df.totalDeploys);
    expect(r.meta.lt.sampleN).toBe(r.data.aggregate.lt.n);
  });
});

describe('runPrCycle', () => {
  it('returns { data, meta } with 4 component envelopes', async () => {
    const r = await runPrCycle(h.db, scope);
    expect(r.data).toBeDefined();
    for (const k of ['coding', 'pickup', 'review', 'merge'] as const) {
      expect(r.meta[k].metric).toBe(`pr_cycle_${k}`);
      expect(r.meta[k].sampleN).toBe(r.data[k].n);
    }
  });
});

describe('runFlow', () => {
  it('returns envelopes with flow_efficiency prereq propagated', async () => {
    const r = await runFlow(h.db, scope);
    expect(r.meta.throughput.metric).toBe('flow_throughput');
    expect(r.meta.wip.metric).toBe('flow_wip');
    expect(r.meta.efficiency.metric).toBe('flow_efficiency');
    expect(r.meta.efficiency.prereq).toBeDefined();
    expect(r.meta.efficiency.prereq?.ok).toBe(r.data.flowEfficiency.prereqOk);
    expect(r.meta.distribution.metric).toBe('flow_distribution');
  });
});

describe('runReviewHealth', () => {
  it('returns four meta envelopes', async () => {
    const r = await runReviewHealth(h.db, scope);
    expect(r.meta.coverage.metric).toBe('review_coverage');
    expect(r.meta.depthComments.metric).toBe('review_depth_comments');
    expect(r.meta.depthReviewers.metric).toBe('review_depth_reviewers');
    expect(r.meta.requestedChanges.metric).toBe('review_requested_changes_rate');
  });
});

describe('runQuality', () => {
  it('returns reopenRate + revertRate envelopes', async () => {
    const r = await runQuality(h.db, scope);
    expect(r.meta.reopenRate.metric).toBe('reopen_rate');
    expect(r.meta.revertRate.metric).toBe('revert_rate');
  });
});

describe('runOutliers', () => {
  it('returns { data } without a meta envelope (no sub-metric dispatch)', async () => {
    const r = await runOutliers(h.db, scope);
    expect(r.data).toBeDefined();
    expect(r.data.ticketHops).toBeDefined();
  });
});

describe('runBottlenecks', () => {
  it('returns { data, meta: { uiHint, warning } }', async () => {
    const r = await runBottlenecks(h.db, scope);
    expect(r.data).toBeDefined();
    expect(r.meta.uiHint).toBe('operational-triage');
    expect(r.meta.warning).toContain('operational triage');
  });
});

describe('runHotspots', () => {
  it('returns { data } without meta', async () => {
    const r = await runHotspots(h.db, scope);
    expect(r.data).toBeDefined();
  });
});

describe('runCiPipelines', () => {
  it('returns passRate/duration/flakyShas envelopes', async () => {
    const r = await runCiPipelines(h.db, scope);
    expect(r.meta.passRate.metric).toBe('ci_pass_rate');
    expect(r.meta.duration.metric).toBe('ci_duration');
    expect(r.meta.flakyShas.metric).toBe('ci_flaky_shas');
  });
});

describe('runSprints', () => {
  it('returns sayDoRatio + scopeChange envelopes', async () => {
    const r = await runSprints(h.db, scope);
    expect(r.meta.sayDoRatio.metric).toBe('sprint_say_do_ratio');
    expect(r.meta.scopeChange.metric).toBe('sprint_scope_change');
  });
});

describe('runReviewIterations', () => {
  it('returns iterations envelope', async () => {
    const r = await runReviewIterations(h.db, scope);
    expect(r.meta.iterations.metric).toBe('pr_review_iterations');
  });
});

describe('runForcePush', () => {
  it('returns forcePush envelope', async () => {
    const r = await runForcePush(h.db, scope);
    expect(r.meta.forcePush.metric).toBe('pr_force_push_count');
  });
});

describe('runCycleTimeByType', () => {
  it('returns cycleTime envelope', async () => {
    const r = await runCycleTimeByType(h.db, scope);
    expect(r.meta.cycleTime.metric).toBe('flow_cycle_time_by_type');
  });
});

describe('runCfd', () => {
  it('takes an explicit boardId arg and returns cfd envelope with prereq', async () => {
    await h.db.insert(jiraBoards).values({ id: 99, name: 'B', type: 'scrum', rawJson: '{}' });
    const r = await runCfd(h.db, scope, 99);
    expect(r.meta.cfd.metric).toBe('flow_cfd');
    expect(r.meta.cfd.prereq).toBeDefined();
  });
});

describe('runTimeInStatus', () => {
  it('takes an explicit boardId arg and returns timeInStatus envelope', async () => {
    await h.db.insert(jiraBoards).values({ id: 99, name: 'B', type: 'scrum', rawJson: '{}' });
    const r = await runTimeInStatus(h.db, scope, 99);
    expect(r.meta.timeInStatus.metric).toBe('flow_time_in_status');
  });
});

describe('runTrend', () => {
  it('dispatches a known metric + percentile', async () => {
    const r = await runTrend(h.db, scope, config, {
      metric: 'pr_cycle_pickup',
      percentile: 'p85',
      weeks: 4,
    });
    expect(r.data.metric).toBe('pr_cycle_pickup');
    expect(r.data.percentile).toBe('p85');
    expect(r.data.weeks).toBe(4);
    expect(Array.isArray(r.data.series)).toBe(true);
  });

  it('throws when metric has no trend dispatch registered', async () => {
    await expect(runTrend(h.db, scope, config, { metric: 'unknown_metric' })).rejects.toThrow(
      /no trend dispatch/,
    );
  });

  it("throws when percentile isn't supported for the metric", async () => {
    await expect(
      runTrend(h.db, scope, config, { metric: 'flow_throughput', percentile: 'p99' as 'p50' }),
    ).rejects.toThrow(/not supported/);
  });
});

describe('runScopeSummary', () => {
  it('returns scope summary data', async () => {
    await h.db.insert(jiraIssues).values({
      id: 'I1',
      key: 'P1-1',
      projectId: 'P1',
      created: '2026-04-15T00:00:00.000Z',
      updated: '2026-04-15T00:00:00.000Z',
      rawJson: '{}',
    });
    const r = await runScopeSummary(h.db, scope);
    expect(r.data.repos).toBe(1);
    expect(r.data.issues).toBe(1);
    expect(r.data.from).toBe(scope.from);
  });
});

describe('runBoards', () => {
  it('returns { boards } from jira_boards', async () => {
    await h.db.insert(jiraBoards).values({ id: 1, name: 'A', type: 'scrum', rawJson: '{}' });
    const r = await runBoards(h.db);
    expect(r.boards).toHaveLength(1);
    expect(r.boards[0]?.id).toBe(1);
    expect(r.boards[0]?.name).toBe('A');
  });
});

describe('loadPullRequestDetail', () => {
  it('returns the PR bundle for an existing id', async () => {
    await h.db.insert(ghPullRequests).values({
      id: 1,
      number: 1,
      repoId: 1,
      state: 'closed',
      createdAt: '2026-04-01T00:00:00.000Z',
      updatedAt: '2026-04-01T00:00:00.000Z',
      title: 't',
      rawJson: '{}',
    });
    await h.db.insert(ghReviews).values({
      id: 10,
      prId: 1,
      state: 'APPROVED',
      submittedAt: '2026-04-01T00:00:00.000Z',
      rawJson: '{}',
    });
    const r = await loadPullRequestDetail(h.db, 1);
    expect(r).not.toBeNull();
    expect(r?.pr.id).toBe(1);
    expect(r?.reviews).toHaveLength(1);
  });

  it('returns null for missing id', async () => {
    const r = await loadPullRequestDetail(h.db, 99999);
    expect(r).toBeNull();
  });
});

describe('loadIssueDetail', () => {
  it('returns the issue bundle + changelog for an existing key', async () => {
    await h.db.insert(jiraIssues).values({
      id: 'I1',
      key: 'P1-1',
      projectId: 'P1',
      created: '2026-04-01T00:00:00.000Z',
      updated: '2026-04-01T00:00:00.000Z',
      rawJson: '{}',
    });
    await h.db.insert(jiraIssueChangelog).values({
      id: 'c1',
      issueId: 'I1',
      created: '2026-04-02T00:00:00.000Z',
      itemsJson: '[]',
      rawJson: '{}',
    });
    const r = await loadIssueDetail(h.db, 'P1-1');
    expect(r).not.toBeNull();
    expect(r?.issue.key).toBe('P1-1');
    expect(r?.changelog).toHaveLength(1);
  });

  it('returns null for missing key', async () => {
    const r = await loadIssueDetail(h.db, 'ACME-999999');
    expect(r).toBeNull();
  });
});
