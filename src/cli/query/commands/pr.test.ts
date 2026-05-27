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
  ghReviews,
  jiraIssuePrLinks,
  syncWatermarks,
} from '../../../db/schema.js';
import { buildApp } from '../../../server/app.js';
import { runPrCommand } from './pr.js';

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
  const dir = await mkdtemp(join(tmpdir(), 'dm-pr-'));
  dbPath = join(dir, 't.db');
  await runMigrations(dbPath);
  const h = await openDatabase(dbPath);
  await h.db.insert(ghRepositories).values({
    id: 1,
    fullName: 'a/b',
    ownerLogin: 'a',
    defaultBranch: 'main',
    rawJson: '{}',
  });
  await h.db.insert(ghPullRequests).values({
    id: 42,
    number: 7,
    repoId: 1,
    state: 'closed',
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-02T00:00:00.000Z',
    title: 'fix: broken login',
    rawJson: '{}',
  });
  await h.db.insert(ghReviews).values({
    id: 100,
    prId: 42,
    state: 'APPROVED',
    submittedAt: '2026-04-02T00:00:00.000Z',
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

const runOpts = (explicitFormat?: 'json' | 'table'): Parameters<typeof runPrCommand>[1] => ({
  dbPath,
  config,
  env: { LANG: 'C', LC_ALL: 'C' } as NodeJS.ProcessEnv,
  tty: false,
  noColor: true,
  explicitFormat,
});

describe('runPrCommand', () => {
  it('renders PR metadata in table mode', async () => {
    await runPrCommand('42', { ...runOpts('table'), tty: true });
    const out = stdoutChunks.join('');
    expect(out).toContain('fix: broken login');
    expect(out).toContain('closed');
    expect(out).toContain('reviews');
  });

  it('--json emits body byte-identical to /api/pulls/:id', async () => {
    await runPrCommand('42', runOpts('json'));
    const cliJson = stdoutChunks.join('').trim();

    const h = await openDatabase(dbPath);
    const app = buildApp({ db: h.db, config });
    const res = await app.fetch(new Request('http://test/api/pulls/42'));
    const httpBody = await res.text();
    h.close();

    expect(JSON.parse(cliJson)).toEqual(JSON.parse(httpBody));
  });

  it('non-numeric id → exit code 2 (UsageError)', async () => {
    await runPrCommand('notanumber', runOpts('json'));
    expect(process.exitCode).toBe(2);
    expect(stderrChunks.join('')).toMatch(/Invalid PR id/);
  });

  it('missing id → exit code 2 (matches HTTP 404 semantics)', async () => {
    await runPrCommand('999999', runOpts('json'));
    expect(process.exitCode).toBe(2);
    expect(stderrChunks.join('')).toMatch(/No PR found/);
  });

  it('JSON output includes links.issues with the primary row marked', async () => {
    const h = await openDatabase(dbPath);
    await h.db.insert(jiraIssuePrLinks).values([
      {
        issueKey: 'ACME-1',
        prId: 42,
        source: 'branch',
        confidence: 'strong',
        isPrimary: true,
        contextSnippet: 'feat/ACME-1',
        extractedAt: '2026-04-19T00:00:00.000Z',
      },
      {
        issueKey: 'ACME-2',
        prId: 42,
        source: 'title',
        confidence: 'medium',
        isPrimary: false,
        contextSnippet: 'see also ACME-2',
        extractedAt: '2026-04-19T00:00:00.000Z',
      },
    ]);
    h.close();

    await runPrCommand('42', runOpts('json'));
    const parsed = JSON.parse(stdoutChunks.join('').trim());
    expect(parsed.links.issues).toHaveLength(2);
    const primary = parsed.links.issues.find((i: { isPrimary: boolean }) => i.isPrimary);
    expect(primary.issueKey).toBe('ACME-1');
  });
});
