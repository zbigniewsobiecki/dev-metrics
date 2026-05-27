import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import {
  ghPullRequests,
  ghRepositories,
  ghWorkflowRuns,
  jiraIssues,
  jiraProjects,
} from '../db/schema.js';
import type { MetricScope } from './scope.js';
import { computeScopeSummary } from './scope-summary.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-scope-summary-'));
  await runMigrations(join(dir, 't.db'));
  h = await openDatabase(join(dir, 't.db'));
});
afterEach(() => h.close());

const baseScope = (overrides: Partial<MetricScope> = {}): MetricScope => ({
  from: '2026-01-01T00:00:00.000Z',
  to: '2026-12-31T00:00:00.000Z',
  ...overrides,
});

async function seedAll(): Promise<void> {
  await h.db.insert(ghRepositories).values([
    { id: 1, fullName: 'a/repo1', ownerLogin: 'a', defaultBranch: 'main', rawJson: '{}' },
    { id: 2, fullName: 'a/repo2', ownerLogin: 'a', defaultBranch: 'main', rawJson: '{}' },
  ]);
  await h.db.insert(ghPullRequests).values([
    {
      id: 100,
      repoId: 1,
      number: 1,
      state: 'closed',
      merged: true,
      mergedAt: '2026-04-15T00:00:00.000Z',
      createdAt: '2026-04-15T00:00:00.000Z',
      updatedAt: '2026-04-15T00:00:00.000Z',
      title: 'p1',
      headSha: 'a',
      rawJson: '{}',
    },
    {
      id: 101,
      repoId: 2,
      number: 2,
      state: 'open',
      merged: false,
      mergedAt: null,
      createdAt: '2026-04-15T00:00:00.000Z',
      updatedAt: '2026-04-15T00:00:00.000Z',
      title: 'p2',
      headSha: 'b',
      rawJson: '{}',
    },
  ]);
  await h.db.insert(ghWorkflowRuns).values([
    {
      id: 1000,
      repoId: 1,
      headSha: 'a',
      event: 'push',
      runNumber: 1,
      createdAt: '2026-04-15T00:00:00.000Z',
      updatedAt: '2026-04-15T00:00:00.000Z',
      rawJson: '{}',
    },
  ]);
  await h.db.insert(jiraProjects).values({ id: 'P1', key: 'P1', name: 'Project 1', rawJson: '{}' });
  await h.db.insert(jiraIssues).values([
    {
      id: 'I1',
      key: 'P1-1',
      projectId: 'P1',
      created: '2026-04-15T00:00:00.000Z',
      updated: '2026-04-15T00:00:00.000Z',
      rawJson: '{}',
    },
  ]);
}

describe('computeScopeSummary', () => {
  it('returns counts shape with from/to/team passthrough', async () => {
    await seedAll();
    const summary = await computeScopeSummary(h.db, baseScope({ team: 'platform' }));
    expect(summary.prs).toBe(2);
    expect(summary.issues).toBe(1);
    expect(summary.workflowRuns).toBe(1);
    expect(summary.repos).toBe(2);
    expect(summary.jiraProjects).toBe(1);
    expect(summary.team).toBe('platform');
    expect(summary.from).toBe('2026-01-01T00:00:00.000Z');
    expect(summary.to).toBe('2026-12-31T00:00:00.000Z');
  });

  it('respects repo + jira project filters', async () => {
    await seedAll();
    const summary = await computeScopeSummary(
      h.db,
      baseScope({ repos: ['a/repo1'], jiraProjects: ['P1'] }),
    );
    expect(summary.prs).toBe(1);
    expect(summary.repos).toBe(1);
    expect(summary.workflowRuns).toBe(1);
    expect(summary.issues).toBe(1);
    expect(summary.jiraProjects).toBe(1);
  });

  it('handles empty DB cleanly', async () => {
    const summary = await computeScopeSummary(h.db, baseScope());
    expect(summary.prs).toBe(0);
    expect(summary.issues).toBe(0);
    expect(summary.workflowRuns).toBe(0);
    expect(summary.repos).toBe(0);
    expect(summary.jiraProjects).toBe(0);
    expect(summary.team).toBeUndefined();
  });
});
