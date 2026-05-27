import type { Db } from '../../db/client.js';
import { ghCommitParents, ghCommits, ghPrCommits } from '../../db/schema.js';
import { extract } from '../../stitching/extract.js';
import { writeLinksForCommit } from '../../stitching/store.js';
import type { GitHubOctokit } from '../client.js';
import { type GitHubUserShape, upsertUser } from './users.js';

interface Opts {
  owner: string;
  repo: string;
  repoId: number;
  prId: number;
  prNumber: number;
  allowlist?: ReadonlySet<string>;
}

/*
 * Ingest the commits associated with a single PR via
 * `GET /repos/{owner}/{repo}/pulls/{pull_number}/commits`.
 *
 * Populates three tables:
 *   - `gh_pr_commits` — the PR→SHA link with sequential ordinals (the
 *     `prId + sha` primary key makes this idempotent via
 *     onConflictDoNothing).
 *   - `gh_commits` — backfills rows for SHAs the default-branch commit
 *     sync hasn't seen yet (PRs can contain commits that never reach the
 *     default branch — dropped during rebase, force-pushed away, merged
 *     to a different target). Without this backfill the PR-Cycle "Coding"
 *     metric joins ghPrCommits → ghCommits and misses every such SHA.
 *   - `gh_commit_parents` — the DAG edges for each backfilled SHA. The
 *     default-branch walk writes these only for commits on the mainline;
 *     squash-merged / force-pushed SHAs would otherwise be orphaned and
 *     invisible to any graph-walking analysis (change-lead-time, merge-
 *     base, etc.).
 *
 * The per-PR loop in `sync.ts` calls this alongside `ingestReviewsForPr`
 * and `ingestTimeline`. No watermark — commits on a PR are few and
 * stable; fetching them each sync is cheap (one request per PR).
 */
export async function ingestPrCommits(client: GitHubOctokit, db: Db, opts: Opts): Promise<number> {
  let count = 0;
  let ordinal = 0;
  const it = client.paginate.iterator(client.rest.pulls.listCommits, {
    owner: opts.owner,
    repo: opts.repo,
    pull_number: opts.prNumber,
    per_page: 100,
  });

  for await (const page of it) {
    for (const c of page.data as Array<{
      sha?: string;
      commit?: {
        author?: { name?: string | null; email?: string | null; date?: string | null };
        committer?: { name?: string | null; email?: string | null; date?: string | null };
        message?: string;
        tree?: { sha?: string };
      };
      author?: GitHubUserShape | null;
      committer?: GitHubUserShape | null;
      parents?: Array<{ sha?: string }>;
    }>) {
      if (!c.sha) continue;

      // Backfill gh_commits if this SHA hasn't been seen by the default-branch
      // commit sync. onConflictDoNothing preserves existing rows intact.
      const authorId = await upsertUser(db, c.author);
      const committerId = await upsertUser(db, c.committer);
      await db
        .insert(ghCommits)
        .values({
          sha: c.sha,
          repoId: opts.repoId,
          authorUserId: authorId,
          authorName: c.commit?.author?.name ?? null,
          authorEmail: c.commit?.author?.email ?? null,
          authoredAt: c.commit?.author?.date ?? null,
          committerUserId: committerId,
          committerName: c.commit?.committer?.name ?? null,
          committerEmail: c.commit?.committer?.email ?? null,
          committedAt: c.commit?.committer?.date ?? null,
          message: c.commit?.message ?? null,
          treeSha: c.commit?.tree?.sha ?? null,
          additions: null,
          deletions: null,
          total: null,
          rawJson: JSON.stringify(c),
        })
        .onConflictDoNothing();

      // Link the PR to the SHA; idempotent via the (prId, sha) primary key.
      await db
        .insert(ghPrCommits)
        .values({ prId: opts.prId, sha: c.sha, ordinal })
        .onConflictDoNothing();

      let parentOrdinal = 0;
      for (const p of c.parents ?? []) {
        if (!p.sha) continue;
        await db
          .insert(ghCommitParents)
          .values({ childSha: c.sha, parentSha: p.sha, ordinal: parentOrdinal })
          .onConflictDoNothing();
        parentOrdinal += 1;
      }

      // Extract Jira links from the commit message (same shape as the
      // default-branch walk; squash-merged feature commits get linked here).
      if (opts.allowlist && opts.allowlist.size > 0 && c.commit?.message) {
        const r = extract({
          source: 'commit_msg',
          text: c.commit.message,
          allowlist: opts.allowlist,
          isCommitBody: true,
        });
        await writeLinksForCommit(db, c.sha, r, { now: new Date().toISOString() });
      }

      ordinal += 1;
      count += 1;
    }
  }
  return count;
}
