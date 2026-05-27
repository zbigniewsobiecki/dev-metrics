import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import {
  ghCommits,
  ghPullRequests,
  ghRepositories,
  jiraIssueCommitLinks,
  jiraIssuePrLinks,
  jiraProjects,
} from '../db/schema.js';
import { runCleanupOrphanLinks, runRelink } from './maintenance.js';

let dbPath: string;
// biome-ignore lint/suspicious/noExplicitAny: vi.spyOn generic is awkward
let stderrSpy: any;
let stderrChunks: string[];

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-maint-'));
  dbPath = join(dir, 't.db');
  await runMigrations(dbPath);
  stderrChunks = [];
  stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation((c) => {
    stderrChunks.push(String(c));
    return true;
  });
});
afterEach(() => {
  stderrSpy.mockRestore();
});

async function seedForRelink(): Promise<void> {
  const h = await openDatabase(dbPath);
  await h.db.insert(jiraProjects).values({
    id: 'P1',
    key: 'ACME',
    name: 'Acme',
    rawJson: '{}',
  });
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
    title: 'feat(ACME-7): thing',
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-02T00:00:00.000Z',
    headRef: 'feat/ACME-7-x',
    rawJson: '{}',
  });
  await h.db.insert(ghCommits).values({
    sha: 'c123',
    repoId: 1,
    message: 'feat(ACME-7): work',
    rawJson: '{}',
  });
  h.close();
}

describe('runRelink', () => {
  it('rebuilds links from raw_json without contacting GitHub', async () => {
    await seedForRelink();
    await runRelink({ db: dbPath });
    const h = await openDatabase(dbPath);
    const pr = await h.db.select().from(jiraIssuePrLinks);
    const cm = await h.db.select().from(jiraIssueCommitLinks);
    h.close();
    expect(pr.length).toBeGreaterThan(0);
    expect(cm.length).toBeGreaterThan(0);
  });

  it('is idempotent across repeats', async () => {
    await seedForRelink();
    await runRelink({ db: dbPath });
    const h = await openDatabase(dbPath);
    const countAfter1 =
      (await h.db.select().from(jiraIssuePrLinks)).length +
      (await h.db.select().from(jiraIssueCommitLinks)).length;
    h.close();
    await runRelink({ db: dbPath });
    const h2 = await openDatabase(dbPath);
    const countAfter2 =
      (await h2.db.select().from(jiraIssuePrLinks)).length +
      (await h2.db.select().from(jiraIssueCommitLinks)).length;
    h2.close();
    expect(countAfter1).toBe(countAfter2);
  });

  it('dry-run reports counts without writing', async () => {
    await seedForRelink();
    await runRelink({ db: dbPath, dryRun: true });
    const h = await openDatabase(dbPath);
    const pr = await h.db.select().from(jiraIssuePrLinks);
    const cm = await h.db.select().from(jiraIssueCommitLinks);
    h.close();
    expect(pr).toHaveLength(0);
    expect(cm).toHaveLength(0);
  });
});

describe('runCleanupOrphanLinks', () => {
  it('deletes links whose project is no longer in jira_projects', async () => {
    const h = await openDatabase(dbPath);
    await h.db.insert(jiraProjects).values({
      id: 'P1',
      key: 'ACME',
      name: 'Acme',
      rawJson: '{}',
    });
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
        issueKey: 'OLD-1',
        prId: 42,
        source: 'branch',
        confidence: 'strong',
        isPrimary: false,
        contextSnippet: '',
        extractedAt: '2026-04-19T00:00:00.000Z',
      },
    ]);
    h.close();

    await runCleanupOrphanLinks({ db: dbPath });
    const h2 = await openDatabase(dbPath);
    const rows = await h2.db.select().from(jiraIssuePrLinks);
    h2.close();
    expect(rows.map((r) => r.issueKey)).toEqual(['ACME-1']);
  });
});
