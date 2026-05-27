/*
 * Shared API fixtures for the audit tests. Every route renders against the
 * same canned responses so the audits are deterministic.
 */

const DIST = { n: 47, min: 60, p50: 600, p75: 1200, p85: 2100, p95: 4800, max: 7200 };

export function apiFixture(path: string): unknown {
  if (path === '/api/health') return { ok: true, ready: true };
  if (path === '/api/scope-summary') {
    return {
      data: {
        prs: 47,
        issues: 2446,
        workflowRuns: 218,
        repos: 2,
        jiraProjects: 1,
        from: '2026-04-01T00:00:00Z',
        to: '2026-04-18T23:59:59Z',
      },
    };
  }
  if (path === '/api/scope/options') {
    return { data: { repos: ['a/b', 'c/d'], jiraProjects: ['P1'] } };
  }
  if (path === '/api/metrics/dora') {
    return {
      data: {
        perRepo: [
          {
            repo: 'a/b',
            source: 'deployments-api',
            df: { totalDeploys: 3 },
            lt: DIST,
            cfr: { value: 0, failures: 0, total: 3 },
            mttr: DIST,
            prereq: { ok: true },
          },
        ],
        aggregate: {
          df: { totalDeploys: 3 },
          lt: DIST,
          cfr: { value: 0, failures: 0, total: 3 },
          mttr: DIST,
        },
      },
      meta: { df: {}, lt: {}, cfr: {}, mttr: {} },
    };
  }
  if (path === '/api/metrics/pr-cycle') {
    return {
      data: {
        coding: DIST,
        pickup: DIST,
        review: DIST,
        merge: DIST,
        n: 47,
        nullBreakdown: { noCommits: 0, noReview: 0, noApproval: 0 },
      },
      meta: { coding: {}, pickup: {}, review: {}, merge: {} },
    };
  }
  if (path === '/api/metrics/force-push') {
    return { data: { dist: DIST, n: 47 }, meta: { forcePush: {} } };
  }
  if (path === '/api/metrics/flow') {
    return {
      data: {
        throughput: [{ week: '2026-W15', count: 5 }],
        wipSeries: [{ day: '2026-04-01', count: 3 }],
        flowEfficiency: { value: 0.4, prereqOk: true, reason: undefined },
        flowDistribution: [{ type: 'feature', count: 10, ratio: 0.5 }],
        cycleTime: DIST,
        littleLaw: { avgWip: 3, avgThroughput: 2, avgCycleTime: 1.5, consistent: true },
      },
      meta: { efficiency: {} },
    };
  }
  if (path === '/api/boards') return { boards: [] };
  if (path === '/api/metrics/cfd') {
    return {
      data: { boardId: null, boardName: null, columns: [], buckets: [], n: 0, prereq: { ok: false, reason: 'no board' } },
    };
  }
  if (path === '/api/metrics/time-in-status') {
    return {
      data: { boardId: null, boardName: null, perColumn: [], prereq: { ok: false, reason: 'no board' } },
    };
  }
  if (path === '/api/metrics/cycle-time-by-type') {
    return { data: { perType: [], nTotal: 0 } };
  }
  if (path === '/api/metrics/review-health') {
    return {
      data: {
        coverage: { value: 0.8, reviewed: 40, total: 50 },
        depthComments: DIST,
        depthReviewers: DIST,
        requestedChangesRate: { value: 0.1, prs_with_changes: 5, total: 50 },
      },
      meta: {},
    };
  }
  if (path === '/api/metrics/review-iterations') {
    return { data: { dist: DIST, n: 47 }, meta: {} };
  }
  if (path === '/api/metrics/quality') {
    return {
      data: {
        reopenRate: { value: 0.05, reopened: 2, total: 40 },
        revertRate: { value: 0.01, reverts: 1, total: 100 },
      },
      meta: {},
    };
  }
  if (path === '/api/metrics/outliers') {
    return { data: { prSize: [], prAge: [], ticketCycle: [], ticketHops: [] } };
  }
  if (path === '/api/metrics/bottlenecks') {
    return { data: { stalePrs: [], reviewerLoad: [], uiHint: '' } };
  }
  if (path === '/api/metrics/hotspots') {
    return { data: [] };
  }
  if (path === '/api/metrics/pipelines') {
    return {
      data: {
        counts: { success: 100, failure: 20, cancelled: 5, other: 0, total: 125 },
        passRate: 0.8,
        duration: DIST,
        flakyShas: [],
        n: 125,
        prereq: { ok: true },
      },
      meta: { passRate: {}, duration: {} },
    };
  }
  if (path === '/api/metrics/sprints') {
    return { data: { sprints: [], summary: { medianRatio: null, n: 0 } }, meta: {} };
  }
  if (path === '/api/user-mapping') {
    return { mapping: [], githubUsers: [] };
  }
  if (path.startsWith('/api/metrics/trend')) {
    return { data: { series: [] } };
  }
  return { data: {} };
}
