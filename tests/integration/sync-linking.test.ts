import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import {
  ghRepositories,
  jiraIssuePrLinks,
  jiraProjects,
} from '../../src/db/schema.js';
import type { GitHubOctokit } from '../../src/github/client.js';
import { ingestPullRequests } from '../../src/github/ingest/pull-requests.js';
import { loadAllowlist } from '../../src/stitching/allowlist-loader.js';

/*
 * Full integration test for plan 005/2: seed a repo + project, feed PR
 * fixtures through the ingest path with a real allowlist loaded from
 * `jira_projects`, and assert the junction tables reflect the deterministic
 * extractor output.
 */

function stubClient(prs: Array<Record<string, unknown>>): GitHubOctokit {
  return {
    paginate: {
      iterator: () => {
        let done = false;
        return {
          async *[Symbol.asyncIterator]() {
            if (!done) {
              yield { data: prs };
              done = true;
            }
          },
        };
      },
    },
    rest: {
      pulls: {
        list: {},
        get: async () => ({
          data: { additions: 0, deletions: 0, changed_files: 0, commits: 0 },
        }),
      },
    },
  } as unknown as GitHubOctokit;
}

function prFixture(over: Partial<Record<string, unknown>>): Record<string, unknown> {
  return {
    id: 100,
    number: 42,
    state: 'closed',
    draft: false,
    merged_at: '2026-04-10T13:00:00Z',
    closed_at: '2026-04-10T13:00:00Z',
    created_at: '2026-04-10T12:00:00Z',
    updated_at: '2026-04-10T13:00:00Z',
    title: 't',
    body: null,
    base: { ref: 'main', sha: 'base' },
    head: { ref: 'feature/foo', sha: 'head' },
    merge_commit_sha: null,
    author_association: 'MEMBER',
    auto_merge: null,
    labels: [],
    assignees: [],
    requested_reviewers: [],
    requested_teams: [],
    user: { id: 1, login: 'alice', type: 'User' },
    ...over,
  };
}

describe('integration: sync → link extraction', () => {
  let h: DatabaseHandle;

  beforeEach(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dm-int-links-'));
    const path = join(dir, 't.db');
    await runMigrations(path);
    h = await openDatabase(path);
    await h.db.insert(jiraProjects).values({
      id: 'P1',
      key: 'ACME',
      name: 'Acme',
      rawJson: '{}',
    });
    await h.db.insert(ghRepositories).values({
      id: 10,
      fullName: 'acme/core',
      ownerLogin: 'acme',
      defaultBranch: 'main',
      rawJson: '{}',
    });
  });

  it('produces the expected link-table contents for a mixed fixture set', async () => {
    const allowlist = await loadAllowlist(h.db);
    const prs = [
      prFixture({
        id: 1001,
        number: 1,
        head: { ref: 'feat/ACME-1-setup', sha: 'h1' },
        title: 'feat: setup',
      }),
      prFixture({
        id: 1002,
        number: 2,
        head: { ref: 'fix/unrelated', sha: 'h2' },
        title: '[ACME-2] bugfix',
        body: 'fixes ACME-2 and references ACME-3',
      }),
      prFixture({
        id: 1003,
        number: 3,
        head: { ref: 'chore/no-ticket', sha: 'h3' },
        title: 'chore: update ios project files',
        body: null,
      }),
    ];
    await ingestPullRequests(stubClient(prs), h.db, {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      window: { from: '2026-04-01T00:00:00Z', to: '2026-05-01T00:00:00Z', fullResync: false },
      allowlist,
    });

    const pr1001 = await h.db
      .select()
      .from(jiraIssuePrLinks)
      .where(eq(jiraIssuePrLinks.prId, 1001));
    expect(pr1001.map((r) => r.issueKey)).toEqual(['ACME-1']);
    expect(pr1001.find((r) => r.isPrimary)?.issueKey).toBe('ACME-1');

    const pr1002 = await h.db
      .select()
      .from(jiraIssuePrLinks)
      .where(eq(jiraIssuePrLinks.prId, 1002));
    const keys1002 = pr1002.map((r) => r.issueKey).sort();
    expect(keys1002).toEqual(['ACME-2', 'ACME-2', 'ACME-3']); // ACME-2 from title + body, ACME-3 from body
    // Primary: title beats body → ACME-2 via title source.
    const primary1002 = pr1002.find((r) => r.isPrimary);
    expect(primary1002?.issueKey).toBe('ACME-2');
    expect(primary1002?.source).toBe('title');

    const pr1003 = await h.db
      .select()
      .from(jiraIssuePrLinks)
      .where(eq(jiraIssuePrLinks.prId, 1003));
    expect(pr1003).toHaveLength(0);
  });

  it('re-running ingest is idempotent (no duplicates, no primary flap)', async () => {
    const allowlist = await loadAllowlist(h.db);
    const prs = [
      prFixture({
        id: 2001,
        number: 1,
        head: { ref: 'feat/ACME-9-x', sha: 'h1' },
        title: 'feat(ACME-9): x',
      }),
    ];
    const opts = {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      window: { from: '2026-04-01T00:00:00Z', to: '2026-05-01T00:00:00Z', fullResync: false },
      allowlist,
    };
    await ingestPullRequests(stubClient(prs), h.db, opts);
    const before = await h.db
      .select()
      .from(jiraIssuePrLinks)
      .where(eq(jiraIssuePrLinks.prId, 2001));
    await ingestPullRequests(stubClient(prs), h.db, opts);
    const after = await h.db
      .select()
      .from(jiraIssuePrLinks)
      .where(eq(jiraIssuePrLinks.prId, 2001));
    expect(before.length).toBe(after.length);
    expect(before.filter((r) => r.isPrimary).length).toBe(1);
    expect(after.filter((r) => r.isPrimary).length).toBe(1);
  });

  it('adding a new Jira project to the allowlist retroactively produces links via relink', async () => {
    // PR exists referencing NEW-1, but NEW project not yet in jira_projects.
    const allowlistBefore = await loadAllowlist(h.db);
    const prs = [
      prFixture({
        id: 3001,
        number: 1,
        head: { ref: 'feat/NEW-1-setup', sha: 'h' },
        title: 'feat: NEW-1',
      }),
    ];
    await ingestPullRequests(stubClient(prs), h.db, {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      window: { from: '2026-04-01T00:00:00Z', to: '2026-05-01T00:00:00Z', fullResync: false },
      allowlist: allowlistBefore,
    });
    const linksPre = await h.db
      .select()
      .from(jiraIssuePrLinks)
      .where(eq(jiraIssuePrLinks.prId, 3001));
    expect(linksPre).toHaveLength(0);

    // Now add the NEW project and rebuild via the store's rebuildAllPrLinks.
    await h.db.insert(jiraProjects).values({
      id: 'P2',
      key: 'NEW',
      name: 'New project',
      rawJson: '{}',
    });
    const { rebuildAllPrLinks } = await import('../../src/stitching/store.js');
    const allowlistAfter = await loadAllowlist(h.db);
    await rebuildAllPrLinks(h.db, allowlistAfter, { now: '2026-04-19T00:00:00Z' });

    const linksPost = await h.db
      .select()
      .from(jiraIssuePrLinks)
      .where(eq(jiraIssuePrLinks.prId, 3001));
    expect(linksPost.length).toBeGreaterThan(0);
    expect(linksPost.every((r) => r.issueKey.startsWith('NEW-'))).toBe(true);
  });
});
