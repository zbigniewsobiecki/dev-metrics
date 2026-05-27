import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../../db/client.js';
import { runMigrations } from '../../db/migrate.js';
import {
  ghCommitParents,
  ghCommits,
  ghPrCommits,
  ghPullRequests,
  ghRepositories,
} from '../../db/schema.js';
import type { GitHubOctokit } from '../client.js';
import { ingestPrCommits } from './pr-commits.js';

/*
 * Stub Octokit — only the .paginate.iterator() + .rest.pulls.listCommits
 * surface used by ingestPrCommits. Each call yields a single page of
 * pre-canned commits.
 */
function stubClient(pages: Array<Array<unknown>>): GitHubOctokit {
  return {
    paginate: {
      iterator: () => {
        let i = 0;
        return {
          async *[Symbol.asyncIterator]() {
            while (i < pages.length) {
              yield { data: pages[i] as unknown[] };
              i += 1;
            }
          },
        };
      },
    },
    rest: { pulls: { listCommits: {} } },
  } as unknown as GitHubOctokit;
}

const COMMIT_A = {
  sha: 'aaa111',
  commit: {
    author: { name: 'Alice', email: 'a@x.com', date: '2026-04-10T09:00:00Z' },
    committer: { name: 'Alice', email: 'a@x.com', date: '2026-04-10T09:00:00Z' },
    message: 'first commit',
    tree: { sha: 't1' },
  },
  author: { id: 1, login: 'alice', type: 'User' },
  committer: { id: 1, login: 'alice', type: 'User' },
};

const COMMIT_B = {
  sha: 'bbb222',
  commit: {
    author: { name: 'Alice', email: 'a@x.com', date: '2026-04-11T10:00:00Z' },
    committer: { name: 'Alice', email: 'a@x.com', date: '2026-04-11T10:00:00Z' },
    message: 'second commit',
    tree: { sha: 't2' },
  },
  author: { id: 1, login: 'alice', type: 'User' },
  committer: { id: 1, login: 'alice', type: 'User' },
};

describe('ingestPrCommits', () => {
  let h: DatabaseHandle;

  beforeEach(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-prc-'));
    const path = join(dir, 't.db');
    await runMigrations(path);
    h = await openDatabase(path);

    // Required parents: one repo + one PR (ghPrCommits has a FK on prId).
    await h.db.insert(ghRepositories).values({
      id: 10,
      fullName: 'acme/core',
      ownerLogin: 'acme',
      defaultBranch: 'main',
      rawJson: '{}',
    });
    await h.db.insert(ghPullRequests).values({
      id: 500,
      repoId: 10,
      number: 42,
      state: 'closed',
      title: 't',
      createdAt: '2026-04-10T12:00:00Z',
      updatedAt: '2026-04-11T12:00:00Z',
      headSha: 'bbb222',
      rawJson: '{}',
    });
  });

  it('inserts rows into gh_pr_commits with sequential ordinals', async () => {
    const client = stubClient([[COMMIT_A, COMMIT_B]]);
    const count = await ingestPrCommits(client, h.db, {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      prId: 500,
      prNumber: 42,
    });
    expect(count).toBe(2);

    const rows = await h.db
      .select()
      .from(ghPrCommits)
      .where(eq(ghPrCommits.prId, 500))
      .orderBy(asc(ghPrCommits.ordinal));
    expect(rows.map((r) => r.sha)).toEqual(['aaa111', 'bbb222']);
    expect(rows.map((r) => r.ordinal)).toEqual([0, 1]);
  });

  it('backfills gh_commits rows for SHAs the commit sync has not yet seen', async () => {
    const client = stubClient([[COMMIT_A]]);
    await ingestPrCommits(client, h.db, {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      prId: 500,
      prNumber: 42,
    });
    const [row] = await h.db.select().from(ghCommits).where(eq(ghCommits.sha, 'aaa111'));
    expect(row?.authoredAt).toBe('2026-04-10T09:00:00Z');
    expect(row?.message).toBe('first commit');
  });

  it('is idempotent — re-running does not duplicate pr_commits rows', async () => {
    const pages: Array<Array<unknown>> = [[COMMIT_A, COMMIT_B]];
    const mk = () => stubClient(pages);
    await ingestPrCommits(mk(), h.db, {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      prId: 500,
      prNumber: 42,
    });
    await ingestPrCommits(mk(), h.db, {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      prId: 500,
      prNumber: 42,
    });
    const rows = await h.db.select().from(ghPrCommits).where(eq(ghPrCommits.prId, 500));
    expect(rows).toHaveLength(2);
  });

  it('skips entries missing a sha (defensive)', async () => {
    const client = stubClient([[COMMIT_A, { commit: { message: 'no sha' } }]]);
    const count = await ingestPrCommits(client, h.db, {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      prId: 500,
      prNumber: 42,
    });
    expect(count).toBe(1);
  });

  it('writes gh_commit_parents edges with ordinals (incl. merge commits)', async () => {
    const withOneParent = {
      ...COMMIT_A,
      parents: [{ sha: 'parent_of_A' }],
    };
    const mergeCommit = {
      ...COMMIT_B,
      parents: [{ sha: 'mainline' }, { sha: 'feature' }],
    };
    const client = stubClient([[withOneParent, mergeCommit]]);
    await ingestPrCommits(client, h.db, {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      prId: 500,
      prNumber: 42,
    });

    const edges = await h.db
      .select()
      .from(ghCommitParents)
      .orderBy(asc(ghCommitParents.childSha), asc(ghCommitParents.ordinal));
    expect(edges).toEqual([
      { childSha: 'aaa111', parentSha: 'parent_of_A', ordinal: 0 },
      { childSha: 'bbb222', parentSha: 'mainline', ordinal: 0 },
      { childSha: 'bbb222', parentSha: 'feature', ordinal: 1 },
    ]);

    // Idempotent on replay.
    await ingestPrCommits(stubClient([[withOneParent, mergeCommit]]), h.db, {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      prId: 500,
      prNumber: 42,
    });
    const edgesAgain = await h.db.select().from(ghCommitParents);
    expect(edgesAgain).toHaveLength(3);
  });

  it('paginates through multiple pages', async () => {
    const client = stubClient([[COMMIT_A], [COMMIT_B]]);
    const count = await ingestPrCommits(client, h.db, {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      prId: 500,
      prNumber: 42,
    });
    expect(count).toBe(2);
    const rows = await h.db
      .select()
      .from(ghPrCommits)
      .where(eq(ghPrCommits.prId, 500))
      .orderBy(asc(ghPrCommits.ordinal));
    expect(rows.map((r) => r.ordinal)).toEqual([0, 1]);
  });
});
