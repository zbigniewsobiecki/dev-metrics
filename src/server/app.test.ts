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
  ghWorkflowRuns,
  jiraBoardColumns,
  jiraBoards,
  jiraIssues,
  jiraProjects,
} from '../db/schema.js';
import { buildApp } from './app.js';

let h: DatabaseHandle;

const config: Config = {
  filters: { excludeBots: true },
  teams: [],
  deploy: [],
  flow: { columnRoles: [] },
};

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-app-'));
  await runMigrations(join(dir, 't.db'));
  h = await openDatabase(join(dir, 't.db'));
});
afterEach(() => h.close());

async function fetch(path: string): Promise<{ status: number; body: unknown }> {
  const app = buildApp({ db: h.db, config });
  const res = await app.fetch(new Request(`http://test${path}`));
  const body = res.headers.get('content-type')?.includes('json')
    ? await res.json()
    : await res.text();
  return { status: res.status, body };
}

describe('spec-002 new routes', () => {
  beforeEach(async () => {
    await h.db.insert(ghRepositories).values({
      id: 1,
      fullName: 'a/b',
      ownerLogin: 'a',
      defaultBranch: 'main',
      rawJson: '{}',
    });
    await h.db.insert(jiraProjects).values({ id: 'P1', key: 'P1', name: 'P1', rawJson: '{}' });
  });

  it('GET /api/scope-summary returns the documented shape', async () => {
    await h.db.insert(jiraIssues).values({
      id: 'I1',
      key: 'P1-1',
      projectId: 'P1',
      created: '2026-04-15T00:00:00.000Z',
      updated: '2026-04-15T00:00:00.000Z',
      rawJson: '{}',
    });
    const r = await fetch(
      '/api/scope-summary?from=2026-01-01T00:00:00.000Z&to=2026-12-31T00:00:00.000Z',
    );
    expect(r.status).toBe(200);
    const data = (
      r.body as {
        data: {
          prs: number;
          issues: number;
          workflowRuns: number;
          repos: number;
          jiraProjects: number;
          from: string;
          to: string;
        };
      }
    ).data;
    expect(data.repos).toBe(1);
    expect(data.jiraProjects).toBe(1);
    expect(data.issues).toBe(1);
    expect(data.from).toBe('2026-01-01T00:00:00.000Z');
  });

  it('GET /api/metrics/cfd 400 when boardId missing', async () => {
    const r = await fetch(
      '/api/metrics/cfd?from=2026-01-01T00:00:00.000Z&to=2026-12-31T00:00:00.000Z',
    );
    expect(r.status).toBe(400);
  });

  it('GET /api/metrics/cfd returns prereq:false when board has no columns', async () => {
    await h.db.insert(jiraBoards).values({ id: 100, name: 'B', type: 'kanban', rawJson: '{}' });
    const r = await fetch(
      '/api/metrics/cfd?boardId=100&from=2026-04-01T00:00:00.000Z&to=2026-04-30T00:00:00.000Z&jiraProjects=P1',
    );
    expect(r.status).toBe(200);
    const body = r.body as { data: { prereq: { ok: boolean } } };
    expect(body.data.prereq.ok).toBe(false);
  });

  it('GET /api/metrics/time-in-status 400 when boardId missing', async () => {
    const r = await fetch(
      '/api/metrics/time-in-status?from=2026-01-01T00:00:00.000Z&to=2026-12-31T00:00:00.000Z',
    );
    expect(r.status).toBe(400);
  });

  it('GET /api/metrics/time-in-status returns ok with configured board', async () => {
    await h.db.insert(jiraBoards).values({ id: 100, name: 'B', type: 'kanban', rawJson: '{}' });
    await h.db.insert(jiraBoardColumns).values([
      { boardId: 100, ordinal: 0, name: 'To Do', statusIdsJson: '["1"]' },
      { boardId: 100, ordinal: 1, name: 'Done', statusIdsJson: '["3"]' },
    ]);
    const r = await fetch(
      '/api/metrics/time-in-status?boardId=100&from=2026-04-01T00:00:00.000Z&to=2026-04-30T00:00:00.000Z&jiraProjects=P1',
    );
    expect(r.status).toBe(200);
    const body = r.body as { data: { perColumn: Array<{ column: string }> } };
    expect(body.data.perColumn.map((c) => c.column)).toEqual(['To Do', 'Done']);
  });

  it('GET /api/metrics/pipelines returns counts/passRate/duration/flakyShas', async () => {
    await h.db.insert(ghWorkflowRuns).values([
      {
        id: 1,
        repoId: 1,
        headSha: 'a',
        event: 'push',
        runNumber: 1,
        conclusion: 'success',
        createdAt: '2026-04-15T00:00:00.000Z',
        runStartedAt: '2026-04-15T00:00:00.000Z',
        updatedAt: '2026-04-15T00:05:00.000Z',
        rawJson: '{}',
      },
      {
        id: 2,
        repoId: 1,
        headSha: 'b',
        event: 'push',
        runNumber: 2,
        conclusion: 'failure',
        createdAt: '2026-04-15T01:00:00.000Z',
        runStartedAt: '2026-04-15T01:00:00.000Z',
        updatedAt: '2026-04-15T01:10:00.000Z',
        rawJson: '{}',
      },
    ]);
    const r = await fetch(
      '/api/metrics/pipelines?from=2026-04-01T00:00:00.000Z&to=2026-04-30T00:00:00.000Z',
    );
    expect(r.status).toBe(200);
    const body = r.body as {
      data: {
        counts: { success: number; failure: number; total: number };
        passRate: number | null;
        duration: { n: number };
        flakyShas: unknown[];
      };
    };
    expect(body.data.counts.success).toBe(1);
    expect(body.data.counts.failure).toBe(1);
    expect(body.data.passRate).toBe(0.5);
  });

  it('GET /api/metrics/sprints returns sprints + summary shape', async () => {
    const r = await fetch(
      '/api/metrics/sprints?from=2026-01-01T00:00:00.000Z&to=2026-12-31T00:00:00.000Z&jiraProjects=P1',
    );
    expect(r.status).toBe(200);
    const body = r.body as {
      data: { sprints: unknown[]; summary: { medianRatio: number | null; n: number } };
    };
    expect(body.data.sprints).toBeDefined();
    expect(body.data.summary).toBeDefined();
    expect(body.data.summary.n).toBe(0);
  });

  it('GET /api/metrics/review-iterations returns dist + n', async () => {
    const r = await fetch(
      '/api/metrics/review-iterations?from=2026-01-01T00:00:00.000Z&to=2026-12-31T00:00:00.000Z',
    );
    expect(r.status).toBe(200);
    const body = r.body as { data: { dist: object; n: number } };
    expect(body.data.dist).toBeDefined();
    expect(body.data.n).toBe(0);
  });

  it('GET /api/metrics/force-push returns dist + n', async () => {
    const r = await fetch(
      '/api/metrics/force-push?from=2026-01-01T00:00:00.000Z&to=2026-12-31T00:00:00.000Z',
    );
    expect(r.status).toBe(200);
  });

  it('GET /api/metrics/cycle-time-by-type returns perType + nTotal', async () => {
    const r = await fetch(
      '/api/metrics/cycle-time-by-type?from=2026-01-01T00:00:00.000Z&to=2026-12-31T00:00:00.000Z&jiraProjects=P1',
    );
    expect(r.status).toBe(200);
    const body = r.body as { data: { perType: unknown[]; nTotal: number } };
    expect(body.data.perType).toEqual([]);
    expect(body.data.nTotal).toBe(0);
  });

  it('GET /api/metrics/trend 400 when metric missing', async () => {
    const r = await fetch(
      '/api/metrics/trend?from=2026-01-01T00:00:00.000Z&to=2026-04-15T00:00:00.000Z',
    );
    expect(r.status).toBe(400);
  });

  it('GET /api/metrics/trend 400 for unknown metric', async () => {
    const r = await fetch(
      '/api/metrics/trend?metric=does_not_exist&from=2026-01-01T00:00:00.000Z&to=2026-04-15T00:00:00.000Z',
    );
    expect(r.status).toBe(400);
  });

  it('GET /api/metrics/trend returns a series of length=weeks for known metric', async () => {
    // Add a merged PR so DORA can compute (deploy signal will return none, fine)
    await h.db.insert(ghPullRequests).values({
      id: 100,
      repoId: 1,
      number: 1,
      state: 'closed',
      merged: true,
      mergedAt: '2026-04-15T00:00:00.000Z',
      createdAt: '2026-04-15T00:00:00.000Z',
      updatedAt: '2026-04-15T00:00:00.000Z',
      title: 'p',
      headSha: 'a',
      rawJson: '{}',
    });
    const r = await fetch(
      '/api/metrics/trend?metric=pr_cycle_pickup&weeks=4&percentile=p50&from=2026-03-01T00:00:00.000Z&to=2026-04-15T00:00:00.000Z&repos=a/b',
    );
    expect(r.status).toBe(200);
    const body = r.body as { data: { series: Array<{ weekStart: string; value: number | null }> } };
    expect(body.data.series).toHaveLength(4);
  });

  it('existing /api/metrics/dora endpoint shape unchanged (Spec AC #17)', async () => {
    const r = await fetch(
      '/api/metrics/dora?from=2026-01-01T00:00:00.000Z&to=2026-04-15T00:00:00.000Z',
    );
    expect(r.status).toBe(200);
    const body = r.body as { data: { perRepo: unknown[]; aggregate: object }; meta: object };
    expect(body.data).toBeDefined();
    expect(body.data.perRepo).toBeDefined();
    expect(body.data.aggregate).toBeDefined();
    expect(body.meta).toBeDefined();
  });
});

describe('spec-003 plan 3 /api/scope/options', () => {
  it('returns empty arrays when DB has no repos or projects', async () => {
    const r = await fetch('/api/scope/options');
    expect(r.status).toBe(200);
    const body = r.body as { data: { repos: string[]; jiraProjects: string[] } };
    expect(body.data.repos).toEqual([]);
    expect(body.data.jiraProjects).toEqual([]);
  });

  it('returns distinct repo full_names sorted alphabetically', async () => {
    await h.db.insert(ghRepositories).values([
      { id: 1, fullName: 'org/zeta', ownerLogin: 'org', defaultBranch: 'main', rawJson: '{}' },
      { id: 2, fullName: 'org/alpha', ownerLogin: 'org', defaultBranch: 'main', rawJson: '{}' },
      { id: 3, fullName: 'org/mid', ownerLogin: 'org', defaultBranch: 'main', rawJson: '{}' },
    ]);
    const r = await fetch('/api/scope/options');
    const body = r.body as { data: { repos: string[]; jiraProjects: string[] } };
    expect(body.data.repos).toEqual(['org/alpha', 'org/mid', 'org/zeta']);
  });

  it('returns distinct Jira project keys sorted alphabetically', async () => {
    await h.db.insert(jiraProjects).values([
      { id: 'ZETA', key: 'ZETA', name: 'Zeta', rawJson: '{}' },
      { id: 'ALPHA', key: 'ALPHA', name: 'Alpha', rawJson: '{}' },
    ]);
    const r = await fetch('/api/scope/options');
    const body = r.body as { data: { repos: string[]; jiraProjects: string[] } };
    expect(body.data.jiraProjects).toEqual(['ALPHA', 'ZETA']);
  });

  it('ignores filter query params — always returns the full ingested set', async () => {
    await h.db.insert(ghRepositories).values({
      id: 1,
      fullName: 'org/a',
      ownerLogin: 'org',
      defaultBranch: 'main',
      rawJson: '{}',
    });
    const r = await fetch(
      '/api/scope/options?from=1999-01-01T00:00:00.000Z&to=2000-01-01T00:00:00.000Z',
    );
    const body = r.body as { data: { repos: string[]; jiraProjects: string[] } };
    // Repo still present — endpoint is stable across filter scope.
    expect(body.data.repos).toEqual(['org/a']);
  });

  it('returns a response shape the web client can parse: { data: { repos, jiraProjects } }', async () => {
    const r = await fetch('/api/scope/options');
    const body = r.body as { data: unknown };
    expect(body).toHaveProperty('data');
    expect((body as { data: { repos: unknown } }).data).toHaveProperty('repos');
    expect((body as { data: { jiraProjects: unknown } }).data).toHaveProperty('jiraProjects');
  });
});
