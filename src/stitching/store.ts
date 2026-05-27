import { and, eq, inArray, notInArray } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import {
  ghCommits,
  ghPullRequests,
  jiraIssueCommitLinks,
  jiraIssuePrLinks,
  jiraProjects,
} from '../db/schema.js';
import { extract } from './extract.js';
import { pickPrimary } from './primary-heuristic.js';
import type { ExtractorResult, LinkSource } from './types.js';

interface WriteOpts {
  now: string;
}

/*
 * Sources owned by the local extractor. `dev_status_api` (plan 3) writes
 * into the same table but with that source value — we leave those rows
 * alone during local re-extraction so the two producers cooperate.
 */
const LOCAL_SOURCES: LinkSource[] = ['branch', 'title', 'body', 'commit_msg', 'commit_footer'];

/*
 * Idempotent upsert of PR-level links for a single PR.
 *
 * Semantics:
 *   - Delete rows whose (issueKey, source) pair is NOT in the new result,
 *     but only among LOCAL_SOURCES. Rows written by dev_status_api survive.
 *   - Upsert each new link (conflict on PK → update confidence, context,
 *     isPrimary, extractedAt).
 *   - Compute the primary via `pickPrimary` over the new links; set
 *     isPrimary=1 on that (issueKey, winning-source) row, and reset every
 *     other row for this PR back to 0. Primary is scoped to LOCAL_SOURCES —
 *     dev_status_api rows never win the primary flag.
 */
export async function writeLinksForPr(
  db: Db,
  prId: number,
  result: ExtractorResult,
  opts: WriteOpts,
): Promise<void> {
  const newKeys = new Set(result.links.map((l) => `${l.issueKey}|${l.source}`));

  // A write with at least one local-source link represents a full local
  // re-extraction for this PR: every LOCAL_SOURCES row not in the new set
  // is stale and gets deleted. A dev-status-only write (no local sources)
  // skips the local cleanup entirely and only upserts its own source's row
  // — local rows are preserved.
  const hasAnyLocalLink = result.links.some((l) =>
    (LOCAL_SOURCES as readonly string[]).includes(l.source),
  );
  if (hasAnyLocalLink) {
    const existing = await db
      .select({
        issueKey: jiraIssuePrLinks.issueKey,
        source: jiraIssuePrLinks.source,
      })
      .from(jiraIssuePrLinks)
      .where(and(eq(jiraIssuePrLinks.prId, prId), inArray(jiraIssuePrLinks.source, LOCAL_SOURCES)));
    for (const row of existing) {
      const k = `${row.issueKey}|${row.source}`;
      if (!newKeys.has(k)) {
        await db
          .delete(jiraIssuePrLinks)
          .where(
            and(
              eq(jiraIssuePrLinks.prId, prId),
              eq(jiraIssuePrLinks.issueKey, row.issueKey),
              eq(jiraIssuePrLinks.source, row.source),
            ),
          );
      }
    }
  }

  // Primary-flag selection is scoped to LOCAL_SOURCES — dev_status_api rows
  // never win isPrimary=1, and a dev-status-only write must not flip
  // isPrimary on an existing local-source row. If the new set has no local
  // sources at all, we skip primary management entirely.
  const localLinks = result.links.filter((l) =>
    (LOCAL_SOURCES as readonly string[]).includes(l.source),
  );
  const hasLocalLinks = localLinks.length > 0;
  const primaryKey = hasLocalLinks ? pickPrimary(localLinks) : undefined;
  // Among links for the primary issueKey, pick the single best source via
  // the same ladder as pickPrimary. Only ONE row per PR ever carries
  // isPrimary=1.
  const sourceRank: Record<LinkSource, number> = {
    branch: 0,
    title: 1,
    body: 2,
    commit_footer: 3,
    commit_msg: 4,
    dev_status_api: 5,
  };
  const primarySource =
    primaryKey === undefined
      ? undefined
      : localLinks
          .filter((l) => l.issueKey === primaryKey)
          .sort((a, b) => sourceRank[a.source] - sourceRank[b.source])[0]?.source;

  for (const link of result.links) {
    // Only local-source rows can carry isPrimary=1.
    const isPrimary =
      (LOCAL_SOURCES as readonly string[]).includes(link.source) &&
      link.issueKey === primaryKey &&
      link.source === primarySource;
    await db
      .insert(jiraIssuePrLinks)
      .values({
        issueKey: link.issueKey,
        prId,
        source: link.source,
        confidence: link.confidence,
        isPrimary,
        contextSnippet: link.contextSnippet,
        extractedAt: opts.now,
      })
      .onConflictDoUpdate({
        target: [jiraIssuePrLinks.issueKey, jiraIssuePrLinks.prId, jiraIssuePrLinks.source],
        set: {
          confidence: link.confidence,
          isPrimary,
          contextSnippet: link.contextSnippet,
          extractedAt: opts.now,
        },
      });
  }

  // Only manage isPrimary when this write established a new primary (i.e.
  // came from a local-source extraction). Dev-status-only writes must not
  // touch isPrimary flags on other rows.
  if (hasLocalLinks && primaryKey !== undefined && primarySource !== undefined) {
    // Reset isPrimary=0 on every OTHER row for this PR: keep the primary
    // (issueKey, source) tuple, flip everything else to 0.
    await db
      .update(jiraIssuePrLinks)
      .set({ isPrimary: false })
      .where(
        and(eq(jiraIssuePrLinks.prId, prId), notInArray(jiraIssuePrLinks.issueKey, [primaryKey])),
      );
    // Second pass: within primary issueKey, reset other sources.
    await db
      .update(jiraIssuePrLinks)
      .set({ isPrimary: false })
      .where(
        and(
          eq(jiraIssuePrLinks.prId, prId),
          eq(jiraIssuePrLinks.issueKey, primaryKey),
          notInArray(jiraIssuePrLinks.source, [primarySource]),
        ),
      );
  }
}

export async function writeLinksForCommit(
  db: Db,
  commitSha: string,
  result: ExtractorResult,
  opts: WriteOpts,
): Promise<void> {
  const newKeys = new Set(result.links.map((l) => `${l.issueKey}|${l.source}`));

  // Same semantics as writeLinksForPr: a write with any local-source link
  // represents a full local re-extraction; dev-status-only writes preserve
  // existing local rows.
  const hasAnyLocalLink = result.links.some((l) =>
    (LOCAL_SOURCES as readonly string[]).includes(l.source),
  );
  if (hasAnyLocalLink) {
    const existing = await db
      .select({
        issueKey: jiraIssueCommitLinks.issueKey,
        source: jiraIssueCommitLinks.source,
      })
      .from(jiraIssueCommitLinks)
      .where(
        and(
          eq(jiraIssueCommitLinks.commitSha, commitSha),
          inArray(jiraIssueCommitLinks.source, LOCAL_SOURCES),
        ),
      );
    for (const row of existing) {
      const k = `${row.issueKey}|${row.source}`;
      if (!newKeys.has(k)) {
        await db
          .delete(jiraIssueCommitLinks)
          .where(
            and(
              eq(jiraIssueCommitLinks.commitSha, commitSha),
              eq(jiraIssueCommitLinks.issueKey, row.issueKey),
              eq(jiraIssueCommitLinks.source, row.source),
            ),
          );
      }
    }
  }

  for (const link of result.links) {
    await db
      .insert(jiraIssueCommitLinks)
      .values({
        issueKey: link.issueKey,
        commitSha,
        source: link.source,
        confidence: link.confidence,
        contextSnippet: link.contextSnippet,
        extractedAt: opts.now,
      })
      .onConflictDoUpdate({
        target: [
          jiraIssueCommitLinks.issueKey,
          jiraIssueCommitLinks.commitSha,
          jiraIssueCommitLinks.source,
        ],
        set: {
          confidence: link.confidence,
          contextSnippet: link.contextSnippet,
          extractedAt: opts.now,
        },
      });
  }
}

export interface OrphanCleanupStats {
  prLinksDeleted: number;
  commitLinksDeleted: number;
  orphanProjectKeys: string[];
}

export async function cleanupOrphanLinks(
  db: Db,
  opts: { dryRun: boolean },
): Promise<OrphanCleanupStats> {
  const projRows = await db.select({ key: jiraProjects.key }).from(jiraProjects);
  const allowed = new Set(projRows.map((r) => r.key.toUpperCase()));

  const prLinks = await db.select({ issueKey: jiraIssuePrLinks.issueKey }).from(jiraIssuePrLinks);
  const commitLinks = await db
    .select({ issueKey: jiraIssueCommitLinks.issueKey })
    .from(jiraIssueCommitLinks);

  const orphanKeysSet = new Set<string>();
  const prefixOf = (key: string): string => {
    const idx = key.indexOf('-');
    return idx === -1 ? key : key.slice(0, idx);
  };

  const orphanPrKeys = new Set<string>();
  for (const r of prLinks) {
    const prefix = prefixOf(r.issueKey).toUpperCase();
    if (!allowed.has(prefix)) {
      orphanKeysSet.add(prefix);
      orphanPrKeys.add(r.issueKey);
    }
  }
  const orphanCommitKeys = new Set<string>();
  for (const r of commitLinks) {
    const prefix = prefixOf(r.issueKey).toUpperCase();
    if (!allowed.has(prefix)) {
      orphanKeysSet.add(prefix);
      orphanCommitKeys.add(r.issueKey);
    }
  }

  const prLinksDeleted =
    orphanPrKeys.size === 0 ? 0 : prLinks.filter((r) => orphanPrKeys.has(r.issueKey)).length;
  const commitLinksDeleted =
    orphanCommitKeys.size === 0
      ? 0
      : commitLinks.filter((r) => orphanCommitKeys.has(r.issueKey)).length;

  if (!opts.dryRun) {
    if (orphanPrKeys.size > 0) {
      await db
        .delete(jiraIssuePrLinks)
        .where(inArray(jiraIssuePrLinks.issueKey, Array.from(orphanPrKeys)));
    }
    if (orphanCommitKeys.size > 0) {
      await db
        .delete(jiraIssueCommitLinks)
        .where(inArray(jiraIssueCommitLinks.issueKey, Array.from(orphanCommitKeys)));
    }
  }

  return {
    prLinksDeleted,
    commitLinksDeleted,
    orphanProjectKeys: Array.from(orphanKeysSet).sort(),
  };
}

/*
 * Rebuild every PR link from stored `raw_json` without contacting GitHub.
 * Used by `dev-metrics maintenance relink`.
 */
export async function rebuildAllPrLinks(
  db: Db,
  allowlist: ReadonlySet<string>,
  opts: WriteOpts,
): Promise<{ prsProcessed: number; linksWritten: number }> {
  const rows = await db
    .select({
      id: ghPullRequests.id,
      title: ghPullRequests.title,
      body: ghPullRequests.body,
      headRef: ghPullRequests.headRef,
    })
    .from(ghPullRequests);
  let linksWritten = 0;
  for (const pr of rows) {
    const aggregated: ExtractorResult = { links: [], rejected: [] };
    const collect = (text: string | null, source: 'branch' | 'title' | 'body'): void => {
      if (!text) return;
      const r = extract({ source, text, allowlist });
      aggregated.links.push(...r.links);
      aggregated.rejected.push(...r.rejected);
    };
    collect(pr.headRef, 'branch');
    collect(pr.title, 'title');
    collect(pr.body, 'body');
    await writeLinksForPr(db, pr.id, aggregated, opts);
    linksWritten += aggregated.links.length;
  }
  return { prsProcessed: rows.length, linksWritten };
}

export async function rebuildAllCommitLinks(
  db: Db,
  allowlist: ReadonlySet<string>,
  opts: WriteOpts,
): Promise<{ commitsProcessed: number; linksWritten: number }> {
  const rows = await db.select({ sha: ghCommits.sha, message: ghCommits.message }).from(ghCommits);
  let linksWritten = 0;
  for (const c of rows) {
    if (!c.message) continue;
    const r = extract({
      source: 'commit_msg',
      text: c.message,
      allowlist,
      isCommitBody: true,
    });
    await writeLinksForCommit(db, c.sha, r, opts);
    linksWritten += r.links.length;
  }
  return { commitsProcessed: rows.length, linksWritten };
}
