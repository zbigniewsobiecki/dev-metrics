import type { Db } from '../../db/client.js';
import { ghCommitParents, ghCommits } from '../../db/schema.js';
import { extract } from '../../stitching/extract.js';
import { writeLinksForCommit } from '../../stitching/store.js';
import { type ProgressSink, withProgress } from '../../util/progress.js';
import { effectiveFrom, type TimeWindow, withinWindow } from '../../util/window.js';
import type { GitHubOctokit } from '../client.js';
import { bumpWatermark, readWatermark } from '../watermark.js';
import { upsertUser } from './users.js';

interface CommitsOptions {
  owner: string;
  repo: string;
  repoId: number;
  defaultBranch: string;
  window: TimeWindow;
  progress?: ProgressSink;
  allowlist?: ReadonlySet<string>;
}

export async function ingestDefaultBranchCommits(
  client: GitHubOctokit,
  db: Db,
  opts: CommitsOptions,
): Promise<{ count: number; latestCommittedAt: string | null }> {
  const scope = `${opts.owner}/${opts.repo}@${opts.defaultBranch}`;
  const wmark = await readWatermark(db, 'gh_commits', scope);
  // Note: GitHub `since` filters by COMMITTER date, not authored date.
  // Rebased commits authored long ago can appear "new" relative to since.
  const since = effectiveFrom(opts.window, wmark);
  let count = 0;
  let pageNum = 0;
  let latestCommittedAt: string | null = null;
  const progressId = `gh-commits:${opts.owner}/${opts.repo}`;

  await withProgress(
    opts.progress,
    progressId,
    0,
    `Commits ${opts.owner}/${opts.repo}@${opts.defaultBranch}`,
    async (tick, note) => {
      // The list-commits endpoint also accepts `until` (committer date upper bound).
      const it = client.paginate.iterator(client.rest.repos.listCommits, {
        owner: opts.owner,
        repo: opts.repo,
        sha: opts.defaultBranch,
        per_page: 100,
        ...(since ? { since } : {}),
        ...(opts.window.to ? { until: opts.window.to } : {}),
      });

      for await (const page of it) {
        pageNum += 1;
        note(`page ${pageNum} (${page.data.length} commits)`);
        for (const c of page.data) {
          const committedAt = c.commit.committer?.date ?? null;
          // Belt-and-braces: respect window.to even though `until` should have filtered server-side.
          if (committedAt && !withinWindow(committedAt, opts.window)) continue;
          const authorId = await upsertUser(db, c.author);
          const committerId = await upsertUser(db, c.committer);
          const authoredAt = c.commit.author?.date ?? null;
          await db
            .insert(ghCommits)
            .values({
              sha: c.sha,
              repoId: opts.repoId,
              authorUserId: authorId,
              authorName: c.commit.author?.name ?? null,
              authorEmail: c.commit.author?.email ?? null,
              authoredAt,
              committerUserId: committerId,
              committerName: c.commit.committer?.name ?? null,
              committerEmail: c.commit.committer?.email ?? null,
              committedAt,
              message: c.commit.message,
              treeSha: c.commit.tree?.sha ?? null,
              additions: null,
              deletions: null,
              total: null,
              rawJson: JSON.stringify(c),
            })
            .onConflictDoNothing();

          // parents
          let ordinal = 0;
          for (const p of c.parents ?? []) {
            await db
              .insert(ghCommitParents)
              .values({ childSha: c.sha, parentSha: p.sha, ordinal })
              .onConflictDoNothing();
            ordinal += 1;
          }

          // Extract Jira links from the commit message.
          if (opts.allowlist && opts.allowlist.size > 0 && c.commit.message) {
            const r = extract({
              source: 'commit_msg',
              text: c.commit.message,
              allowlist: opts.allowlist,
              isCommitBody: true,
            });
            await writeLinksForCommit(db, c.sha, r, { now: new Date().toISOString() });
          }

          count += 1;
          tick();
          if (committedAt && (!latestCommittedAt || committedAt > latestCommittedAt)) {
            latestCommittedAt = committedAt;
          }
        }
      }
    },
  );
  if (latestCommittedAt) await bumpWatermark(db, 'gh_commits', scope, latestCommittedAt);
  return { count, latestCommittedAt };
}
