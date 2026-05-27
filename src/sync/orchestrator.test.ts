import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../config/schema.js';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';

// In-memory fake credential store satisfying the shape syncAll needs.
const fakeStore = {
  retrieve: async (service: string, key: string): Promise<string | null> => {
    if (service === 'github' && key === 'token') return 'gh-token';
    if (service === 'jira' && key === 'baseUrl') return 'https://example.atlassian.net';
    if (service === 'jira' && key === 'email') return 'me@example.com';
    if (service === 'jira' && key === 'token') return 'jira-token';
    return null;
  },
  store: async () => {},
  delete: async () => {},
};

// Each fake records start + end timestamps so we can assert temporal overlap.
const ghTimestamps: { start?: number; end?: number } = {};
const jiraTimestamps: { start?: number; end?: number } = {};
const FAKE_DURATION_MS = 80;

vi.mock('../github/sync.js', async () => ({
  syncGitHub: vi.fn(async () => {
    ghTimestamps.start = Date.now();
    await new Promise((r) => setTimeout(r, FAKE_DURATION_MS));
    ghTimestamps.end = Date.now();
    return [];
  }),
}));

vi.mock('../jira/sync.js', async () => ({
  syncJira: vi.fn(async () => {
    jiraTimestamps.start = Date.now();
    await new Promise((r) => setTimeout(r, FAKE_DURATION_MS));
    jiraTimestamps.end = Date.now();
    return [];
  }),
}));

vi.mock('../github/client.js', async () => ({
  createClient: vi.fn(() => ({})),
  GitHubAuthError: class extends Error {},
}));

vi.mock('../jira/client.js', async () => ({
  createJiraClient: vi.fn(() => ({})),
  JiraAuthError: class extends Error {},
}));

vi.mock('../user-mapping/auto-match.js', () => ({
  runAutoMatch: vi.fn(async () => ({ matched: 7, skipped: 2 })),
}));

// Import AFTER vi.mock so the mocks bind.
const { syncAll } = await import('./orchestrator.js');

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-orch-'));
  await runMigrations(join(dir, 't.db'));
  h = await openDatabase(join(dir, 't.db'));
  ghTimestamps.start = undefined;
  ghTimestamps.end = undefined;
  jiraTimestamps.start = undefined;
  jiraTimestamps.end = undefined;
});

afterEach(() => h.close());

const cfg: Config = {
  filters: { excludeBots: true },
  teams: [],
  deploy: [],
  flow: { columnRoles: [] },
};

describe('syncAll', () => {
  it('runs GitHub and Jira concurrently (temporal overlap, not sequential)', async () => {
    const total = Date.now();
    await syncAll(
      h.db,
      fakeStore,
      { repos: ['a/b'], jiraProjects: ['P1'], window: { from: null, to: null, fullResync: false } },
      { source: 'all', cfg },
    );
    const elapsed = Date.now() - total;

    // Both must have run.
    const ghStart = ghTimestamps.start;
    const ghEnd = ghTimestamps.end;
    const jiraStart = jiraTimestamps.start;
    const jiraEnd = jiraTimestamps.end;
    if (
      ghStart === undefined ||
      ghEnd === undefined ||
      jiraStart === undefined ||
      jiraEnd === undefined
    ) {
      throw new Error('expected both fakes to have recorded start + end timestamps');
    }

    // Critical assertion: the second-started task began BEFORE the first-ended.
    // That's the "parallel" property — sequential execution would have
    // jira.start ≥ gh.end (or vice versa).
    const secondStart = Math.max(ghStart, jiraStart);
    const firstEnd = Math.min(ghEnd, jiraEnd);
    expect(secondStart).toBeLessThan(firstEnd);

    // Sanity: wall clock should be near max(durations), not sum. Allow generous
    // slack for CI scheduler jitter — sequential would be ≥ 2× FAKE_DURATION_MS.
    expect(elapsed).toBeLessThan(FAKE_DURATION_MS * 1.8);
  });

  it('returns userMapping summary from runAutoMatch', async () => {
    const r = await syncAll(
      h.db,
      fakeStore,
      { repos: ['a/b'], jiraProjects: ['P1'], window: { from: null, to: null, fullResync: false } },
      { source: 'all', cfg },
    );
    expect(r.userMapping).toEqual({ matched: 7, skipped: 2 });
  });

  it('with --source github, only GitHub task runs (Jira not invoked)', async () => {
    await syncAll(
      h.db,
      fakeStore,
      { repos: ['a/b'], jiraProjects: ['P1'], window: { from: null, to: null, fullResync: false } },
      { source: 'github', cfg },
    );
    expect(ghTimestamps.start).toBeDefined();
    expect(jiraTimestamps.start).toBeUndefined();
  });

  it('with --source jira, only Jira task runs (GitHub not invoked)', async () => {
    await syncAll(
      h.db,
      fakeStore,
      { repos: ['a/b'], jiraProjects: ['P1'], window: { from: null, to: null, fullResync: false } },
      { source: 'jira', cfg },
    );
    expect(jiraTimestamps.start).toBeDefined();
    expect(ghTimestamps.start).toBeUndefined();
  });

  it('passes a config-derived allowlist to syncGitHub (no DB race)', async () => {
    const { syncGitHub: syncGitHubMock } = await import('../github/sync.js');
    // Fresh DB — `jira_projects` is empty. The orchestrator must still pass a
    // populated allowlist derived from scope.jiraProjects.
    await syncAll(
      h.db,
      fakeStore,
      {
        repos: ['a/b'],
        jiraProjects: ['acme', 'abc'],
        window: { from: null, to: null, fullResync: false },
      },
      { source: 'all', cfg },
    );
    const calls = vi.mocked(syncGitHubMock).mock.calls;
    const call = calls[calls.length - 1]; // pick the most recent, avoid cross-test bleed
    expect(call).toBeDefined();
    const passedOpts = call?.[2];
    expect(passedOpts?.allowlist).toBeDefined();
    expect(passedOpts?.allowlist.has('ACME')).toBe(true);
    expect(passedOpts?.allowlist.has('ABC')).toBe(true);
    // Lowercase variants normalised away — upstream extractor expects uppercase.
    expect(passedOpts?.allowlist.has('acme')).toBe(false);
  });
});
