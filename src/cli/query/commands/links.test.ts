import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../../../config/schema.js';
import { openDatabase } from '../../../db/client.js';
import { runMigrations } from '../../../db/migrate.js';
import {
  ghCommits,
  ghPullRequests,
  ghRepositories,
  jiraIssueCommitLinks,
  jiraIssuePrLinks,
  jiraProjects,
  syncWatermarks,
} from '../../../db/schema.js';
import { runLinksCommand } from './links.js';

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
  const dir = await mkdtemp(join(tmpdir(), 'dm-links-'));
  dbPath = join(dir, 't.db');
  await runMigrations(dbPath);
  const h = await openDatabase(dbPath);
  await h.db.insert(jiraProjects).values({ id: 'P1', key: 'ACME', name: 'Acme', rawJson: '{}' });
  await h.db.insert(ghRepositories).values({
    id: 1,
    fullName: 'a/b',
    ownerLogin: 'a',
    defaultBranch: 'main',
    rawJson: '{}',
  });
  await h.db.insert(ghPullRequests).values({
    id: 42,
    repoId: 1,
    number: 7,
    state: 'closed',
    title: 't',
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-02T00:00:00.000Z',
    rawJson: '{}',
  });
  await h.db.insert(ghCommits).values({ sha: 'abc123', repoId: 1, rawJson: '{}' });
  await h.db.insert(jiraIssuePrLinks).values([
    {
      issueKey: 'ACME-1',
      prId: 42,
      source: 'branch',
      confidence: 'strong',
      isPrimary: true,
      contextSnippet: '',
      extractedAt: '2026-04-19T00:00:00.000Z',
    },
    {
      issueKey: 'ACME-1',
      prId: 42,
      source: 'body',
      confidence: 'weak',
      isPrimary: false,
      contextSnippet: '',
      extractedAt: '2026-04-19T00:00:00.000Z',
    },
  ]);
  await h.db.insert(jiraIssueCommitLinks).values({
    issueKey: 'ACME-1',
    commitSha: 'abc123',
    source: 'commit_msg',
    confidence: 'medium',
    contextSnippet: '',
    extractedAt: '2026-04-19T00:00:00.000Z',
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

const runOpts = (explicitFormat?: 'json' | 'table'): Parameters<typeof runLinksCommand>[1] => ({
  dbPath,
  config,
  env: { LANG: 'C', LC_ALL: 'C' } as NodeJS.ProcessEnv,
  tty: false,
  noColor: true,
  explicitFormat,
});

describe('runLinksCommand', () => {
  it('--issue ACME-1 emits envelope with prs + commits arrays', async () => {
    await runLinksCommand({ issue: 'ACME-1' }, runOpts('json'));
    const parsed = JSON.parse(stdoutChunks.join('').trim());
    expect(parsed.data.issueKey).toBe('ACME-1');
    // default min-confidence is 'medium' → weak row dropped, strong + commit_msg remain.
    expect(parsed.data.prs).toHaveLength(1);
    expect(parsed.data.commits).toHaveLength(1);
  });

  it('--min-confidence weak includes weak rows', async () => {
    await runLinksCommand({ issue: 'ACME-1', minConfidence: 'weak' }, runOpts('json'));
    const parsed = JSON.parse(stdoutChunks.join('').trim());
    expect(parsed.data.prs).toHaveLength(2);
  });

  it('--pr 42 emits envelope with issues array', async () => {
    await runLinksCommand({ pr: '42' }, runOpts('json'));
    const parsed = JSON.parse(stdoutChunks.join('').trim());
    expect(parsed.data.prId).toBe(42);
    // default min-confidence 'medium' → weak body row filtered, strong branch row kept.
    expect(parsed.data.issues).toHaveLength(1);
    expect(parsed.data.issues[0].source).toBe('branch');
  });

  it('rejects invalid --min-confidence value', async () => {
    await runLinksCommand({ issue: 'ACME-1', minConfidence: 'bogus' }, runOpts('json'));
    expect(process.exitCode).toBe(2);
    expect(stderrChunks.join('')).toMatch(/min-confidence/);
  });

  it('stats emits aggregate envelope with by-confidence + by-source counts', async () => {
    await runLinksCommand({ stats: true }, runOpts('json'));
    const parsed = JSON.parse(stdoutChunks.join('').trim());
    expect(parsed.data.byConfidence).toBeDefined();
    expect(parsed.data.bySource).toBeDefined();
    expect(parsed.data.byProject).toBeDefined();
    // 2 PR links (strong + weak) + 1 commit link (medium) = 3 total
    const total = Object.values(parsed.data.byConfidence).reduce(
      (a: number, b) => a + (b as number),
      0,
    );
    expect(total).toBe(3);
  });

  it('rejects both --issue and --pr passed together', async () => {
    await runLinksCommand({ issue: 'ACME-1', pr: '42' }, runOpts('json'));
    expect(process.exitCode).toBe(2);
    expect(stderrChunks.join('')).toMatch(/mutually exclusive/);
  });
});
