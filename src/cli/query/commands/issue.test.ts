import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../../../config/schema.js';
import { openDatabase } from '../../../db/client.js';
import { runMigrations } from '../../../db/migrate.js';
import {
  ghPullRequests,
  ghRepositories,
  jiraIssueChangelog,
  jiraIssuePrLinks,
  jiraIssues,
  jiraProjects,
  syncWatermarks,
} from '../../../db/schema.js';
import { buildApp } from '../../../server/app.js';
import { runIssueCommand } from './issue.js';

const config: Config = {
  filters: { excludeBots: true },
  teams: [],
  deploy: [],
  flow: { columnRoles: [] },
};

let dbPath: string;
let stdoutChunks: string[];
let stderrChunks: string[];
// biome-ignore lint/suspicious/noExplicitAny: vi.spyOn generic is awkward
let stdoutSpy: any;
// biome-ignore lint/suspicious/noExplicitAny: vi.spyOn generic is awkward
let stderrSpy: any;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-issue-'));
  dbPath = join(dir, 't.db');
  await runMigrations(dbPath);
  const h = await openDatabase(dbPath);
  await h.db.insert(jiraProjects).values({ id: 'P1', key: 'ACME', name: 'Acme', rawJson: '{}' });
  await h.db.insert(jiraIssues).values({
    id: 'I1',
    key: 'ACME-123',
    projectId: 'P1',
    created: '2026-04-01T00:00:00.000Z',
    updated: '2026-04-02T00:00:00.000Z',
    issuetype: 'Bug',
    statusName: 'In Progress',
    rawJson: '{}',
  });
  await h.db.insert(jiraIssueChangelog).values({
    id: 'c1',
    issueId: 'I1',
    created: '2026-04-02T00:00:00.000Z',
    itemsJson: '[]',
    rawJson: '{}',
  });
  await h.db.insert(syncWatermarks).values({
    resourceKind: 'test',
    scopeKey: 'x',
    lastUpdatedAt: '2026-04-18T00:00:00.000Z',
  });
  h.close();

  stdoutChunks = [];
  stderrChunks = [];
  stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation((c) => {
    stdoutChunks.push(String(c));
    return true;
  });
  stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation((c) => {
    stderrChunks.push(String(c));
    return true;
  });
});
afterEach(() => {
  stdoutSpy.mockRestore();
  stderrSpy.mockRestore();
  process.exitCode = undefined;
});

const runOpts = (explicitFormat?: 'json' | 'table'): Parameters<typeof runIssueCommand>[1] => ({
  dbPath,
  config,
  env: { LANG: 'C', LC_ALL: 'C' } as NodeJS.ProcessEnv,
  tty: false,
  noColor: true,
  explicitFormat,
});

describe('runIssueCommand', () => {
  it('renders issue metadata in table mode', async () => {
    await runIssueCommand('ACME-123', { ...runOpts('table'), tty: true });
    const out = stdoutChunks.join('');
    expect(out).toContain('ACME-123');
    expect(out).toContain('Bug');
    expect(out).toContain('In Progress');
  });

  it('malformed key → exit 2', async () => {
    await runIssueCommand('not-a-key', runOpts('json'));
    expect(process.exitCode).toBe(2);
    expect(stderrChunks.join('')).toMatch(/Invalid issue key/);
  });

  it('missing key → exit 2', async () => {
    await runIssueCommand('ACME-99999', runOpts('json'));
    expect(process.exitCode).toBe(2);
    expect(stderrChunks.join('')).toMatch(/No issue found/);
  });

  it('--json byte-identical to /api/issues/:key', async () => {
    await runIssueCommand('ACME-123', runOpts('json'));
    const cliJson = stdoutChunks.join('').trim();

    const h = await openDatabase(dbPath);
    const app = buildApp({ db: h.db, config });
    const res = await app.fetch(new Request('http://test/api/issues/ACME-123'));
    const httpBody = await res.text();
    h.close();

    expect(JSON.parse(cliJson)).toEqual(JSON.parse(httpBody));
  });

  it('JSON output includes links.prs array when the issue has linked PRs', async () => {
    // Seed a repo, a PR, and a link.
    const h = await openDatabase(dbPath);
    await h.db.insert(ghRepositories).values({
      id: 1,
      fullName: 'acme/core',
      ownerLogin: 'acme',
      defaultBranch: 'main',
      rawJson: '{}',
    });
    await h.db.insert(ghPullRequests).values({
      id: 200,
      repoId: 1,
      number: 42,
      state: 'closed',
      title: '[ACME-123] thing',
      createdAt: '2026-04-01T00:00:00.000Z',
      updatedAt: '2026-04-02T00:00:00.000Z',
      rawJson: '{}',
    });
    await h.db.insert(jiraIssuePrLinks).values({
      issueKey: 'ACME-123',
      prId: 200,
      source: 'title',
      confidence: 'medium',
      isPrimary: true,
      contextSnippet: '[ACME-123] thing',
      extractedAt: '2026-04-19T00:00:00.000Z',
    });
    h.close();

    await runIssueCommand('ACME-123', runOpts('json'));
    const parsed = JSON.parse(stdoutChunks.join('').trim());
    expect(parsed.links.prs).toHaveLength(1);
    expect(parsed.links.prs[0].prId).toBe(200);
    expect(parsed.links.prs[0].isPrimary).toBe(true);
  });
});
