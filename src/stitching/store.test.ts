import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import {
  ghCommits,
  ghPullRequests,
  ghRepositories,
  jiraIssueCommitLinks,
  jiraIssuePrLinks,
} from '../db/schema.js';
import { cleanupOrphanLinks, writeLinksForCommit, writeLinksForPr } from './store.js';
import type { ExtractorResult } from './types.js';

async function openFresh(): Promise<DatabaseHandle> {
  const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-store-'));
  const path = join(dir, 't.db');
  await runMigrations(path);
  return openDatabase(path);
}

async function seedRepoAndPr(h: DatabaseHandle): Promise<void> {
  await h.db.insert(ghRepositories).values({
    id: 1,
    fullName: 'acme/core',
    ownerLogin: 'acme',
    defaultBranch: 'main',
    rawJson: '{}',
  });
  await h.db.insert(ghPullRequests).values({
    id: 100,
    repoId: 1,
    number: 42,
    state: 'closed',
    title: 't',
    createdAt: '2026-04-10T12:00:00Z',
    updatedAt: '2026-04-11T12:00:00Z',
    rawJson: '{}',
  });
}

async function seedCommit(h: DatabaseHandle, sha: string): Promise<void> {
  await h.db.insert(ghCommits).values({
    sha,
    repoId: 1,
    rawJson: '{}',
  });
}

const NOW = '2026-04-19T00:00:00Z';

describe('writeLinksForPr', () => {
  let h: DatabaseHandle;

  beforeEach(async () => {
    h = await openFresh();
    await seedRepoAndPr(h);
  });

  it('inserts new link rows', async () => {
    const result: ExtractorResult = {
      links: [
        { issueKey: 'ACME-1', source: 'branch', confidence: 'strong', contextSnippet: 'a' },
        { issueKey: 'ACME-2', source: 'title', confidence: 'medium', contextSnippet: 'b' },
      ],
      rejected: [],
    };
    await writeLinksForPr(h.db, 100, result, { now: NOW });
    const rows = await h.db.select().from(jiraIssuePrLinks).where(eq(jiraIssuePrLinks.prId, 100));
    expect(rows).toHaveLength(2);
  });

  it('is idempotent on repeat', async () => {
    const result: ExtractorResult = {
      links: [{ issueKey: 'ACME-1', source: 'branch', confidence: 'strong', contextSnippet: 'a' }],
      rejected: [],
    };
    await writeLinksForPr(h.db, 100, result, { now: NOW });
    await writeLinksForPr(h.db, 100, result, { now: NOW });
    const rows = await h.db.select().from(jiraIssuePrLinks).where(eq(jiraIssuePrLinks.prId, 100));
    expect(rows).toHaveLength(1);
  });

  it('sets isPrimary=1 on exactly one row (branch wins)', async () => {
    const result: ExtractorResult = {
      links: [
        { issueKey: 'ACME-1', source: 'branch', confidence: 'strong', contextSnippet: 'a' },
        { issueKey: 'ACME-2', source: 'title', confidence: 'medium', contextSnippet: 'b' },
        { issueKey: 'ACME-3', source: 'body', confidence: 'medium', contextSnippet: 'c' },
      ],
      rejected: [],
    };
    await writeLinksForPr(h.db, 100, result, { now: NOW });
    const primaries = await h.db
      .select()
      .from(jiraIssuePrLinks)
      .where(and(eq(jiraIssuePrLinks.prId, 100), eq(jiraIssuePrLinks.isPrimary, true)));
    expect(primaries).toHaveLength(1);
    expect(primaries[0]?.issueKey).toBe('ACME-1');
  });

  it('flips isPrimary when extraction changes', async () => {
    await writeLinksForPr(
      h.db,
      100,
      {
        links: [{ issueKey: 'A-1', source: 'branch', confidence: 'strong', contextSnippet: '' }],
        rejected: [],
      },
      { now: NOW },
    );
    // second extraction: different primary
    await writeLinksForPr(
      h.db,
      100,
      {
        links: [{ issueKey: 'A-2', source: 'branch', confidence: 'strong', contextSnippet: '' }],
        rejected: [],
      },
      { now: NOW },
    );
    const rows = await h.db.select().from(jiraIssuePrLinks).where(eq(jiraIssuePrLinks.prId, 100));
    const a2 = rows.find((r) => r.issueKey === 'A-2');
    expect(a2?.isPrimary).toBe(true);
    const a1 = rows.find((r) => r.issueKey === 'A-1');
    expect(a1?.isPrimary).toBeFalsy(); // either deleted or flipped
  });

  it('removes stale links when re-extraction drops a key', async () => {
    await writeLinksForPr(
      h.db,
      100,
      {
        links: [
          { issueKey: 'A-1', source: 'branch', confidence: 'strong', contextSnippet: '' },
          { issueKey: 'A-2', source: 'title', confidence: 'medium', contextSnippet: '' },
        ],
        rejected: [],
      },
      { now: NOW },
    );
    await writeLinksForPr(
      h.db,
      100,
      {
        links: [{ issueKey: 'A-1', source: 'branch', confidence: 'strong', contextSnippet: '' }],
        rejected: [],
      },
      { now: NOW },
    );
    const rows = await h.db.select().from(jiraIssuePrLinks).where(eq(jiraIssuePrLinks.prId, 100));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.issueKey).toBe('A-1');
  });

  it('preserves rows from other sources (e.g. dev_status_api) across local re-extraction', async () => {
    // Plan 3 will write rows with source='dev_status_api'. Plan 2's ingest
    // must never touch those when it re-runs local extraction.
    await h.db.insert(jiraIssuePrLinks).values({
      issueKey: 'A-9',
      prId: 100,
      source: 'dev_status_api',
      confidence: 'strong',
      isPrimary: false,
      contextSnippet: 'from dev-status',
      extractedAt: NOW,
    });
    await writeLinksForPr(
      h.db,
      100,
      {
        links: [{ issueKey: 'A-1', source: 'branch', confidence: 'strong', contextSnippet: '' }],
        rejected: [],
      },
      { now: NOW },
    );
    const rows = await h.db.select().from(jiraIssuePrLinks).where(eq(jiraIssuePrLinks.prId, 100));
    expect(rows.map((r) => r.issueKey).sort()).toEqual(['A-1', 'A-9']);
    // The dev_status_api row survived untouched.
    const preserved = rows.find((r) => r.source === 'dev_status_api');
    expect(preserved?.contextSnippet).toBe('from dev-status');
  });
});

describe('writeLinksForCommit', () => {
  let h: DatabaseHandle;

  beforeEach(async () => {
    h = await openFresh();
    await seedRepoAndPr(h);
    await seedCommit(h, 'abc111');
  });

  it('inserts with (issue_key, commit_sha, source) PK', async () => {
    await writeLinksForCommit(
      h.db,
      'abc111',
      {
        links: [
          {
            issueKey: 'ACME-5',
            source: 'commit_msg',
            confidence: 'medium',
            contextSnippet: 'x',
          },
        ],
        rejected: [],
      },
      { now: NOW },
    );
    const rows = await h.db
      .select()
      .from(jiraIssueCommitLinks)
      .where(eq(jiraIssueCommitLinks.commitSha, 'abc111'));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.issueKey).toBe('ACME-5');
  });

  it('is idempotent on repeat', async () => {
    const payload: ExtractorResult = {
      links: [
        { issueKey: 'ACME-5', source: 'commit_msg', confidence: 'medium', contextSnippet: '' },
      ],
      rejected: [],
    };
    await writeLinksForCommit(h.db, 'abc111', payload, { now: NOW });
    await writeLinksForCommit(h.db, 'abc111', payload, { now: NOW });
    const rows = await h.db
      .select()
      .from(jiraIssueCommitLinks)
      .where(eq(jiraIssueCommitLinks.commitSha, 'abc111'));
    expect(rows).toHaveLength(1);
  });
});

describe('cleanupOrphanLinks', () => {
  let h: DatabaseHandle;

  beforeEach(async () => {
    h = await openFresh();
    await seedRepoAndPr(h);
    await seedCommit(h, 'abc111');
  });

  it('deletes links whose project key is not in jira_projects (PR + commit)', async () => {
    await h.db.insert(jiraIssuePrLinks).values([
      {
        issueKey: 'ACME-1',
        prId: 100,
        source: 'branch',
        confidence: 'strong',
        isPrimary: true,
        contextSnippet: '',
        extractedAt: NOW,
      },
      {
        issueKey: 'OLD-1',
        prId: 100,
        source: 'branch',
        confidence: 'strong',
        isPrimary: false,
        contextSnippet: '',
        extractedAt: NOW,
      },
    ]);
    await h.db.insert(jiraIssueCommitLinks).values([
      {
        issueKey: 'ACME-5',
        commitSha: 'abc111',
        source: 'commit_msg',
        confidence: 'medium',
        contextSnippet: '',
        extractedAt: NOW,
      },
      {
        issueKey: 'OLD-5',
        commitSha: 'abc111',
        source: 'commit_msg',
        confidence: 'medium',
        contextSnippet: '',
        extractedAt: NOW,
      },
    ]);
    // Only ACME is in jira_projects.
    const { jiraProjects } = await import('../db/schema.js');
    await h.db
      .insert(jiraProjects)
      .values({ id: 'p1', key: 'ACME', name: 'Acme', rawJson: '{}' });

    const stats = await cleanupOrphanLinks(h.db, { dryRun: false });
    expect(stats.prLinksDeleted).toBe(1);
    expect(stats.commitLinksDeleted).toBe(1);
    expect(stats.orphanProjectKeys).toEqual(['OLD']);

    const pr = await h.db.select().from(jiraIssuePrLinks);
    expect(pr.map((r) => r.issueKey)).toEqual(['ACME-1']);
    const cm = await h.db.select().from(jiraIssueCommitLinks);
    expect(cm.map((r) => r.issueKey)).toEqual(['ACME-5']);
  });

  it('dry-run reports counts without deleting', async () => {
    await h.db.insert(jiraIssuePrLinks).values({
      issueKey: 'OLD-1',
      prId: 100,
      source: 'branch',
      confidence: 'strong',
      isPrimary: true,
      contextSnippet: '',
      extractedAt: NOW,
    });
    const stats = await cleanupOrphanLinks(h.db, { dryRun: true });
    expect(stats.prLinksDeleted).toBe(1);
    const rows = await h.db.select().from(jiraIssuePrLinks);
    expect(rows).toHaveLength(1);
  });
});
