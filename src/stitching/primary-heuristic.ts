import type { ExtractedLink, LinkSource } from './types.js';

/*
 * Deterministic primary-issue picker. Given the full set of extracted
 * links for a single PR, return the one `issueKey` most likely to be
 * the PR's "main" ticket.
 *
 * Priority ladder (lower rank wins):
 *   branch < title < body < commit_footer < commit_msg < dev_status_api
 *
 * Ties broken by: count descending (useful for commit_msg-only cases),
 * then numeric-aware ascending on the key string — e.g. A-9 < A-10.
 */

const SOURCE_RANK: Record<LinkSource, number> = {
  branch: 0,
  title: 1,
  body: 2,
  commit_footer: 3,
  commit_msg: 4,
  dev_status_api: 5,
};

interface Aggregate {
  issueKey: string;
  minSourceRank: number;
  count: number;
}

function numericAwareCompare(a: string, b: string): number {
  const [ap = '', an = ''] = a.split('-');
  const [bp = '', bn = ''] = b.split('-');
  if (ap !== bp) return ap < bp ? -1 : 1;
  const anum = Number(an);
  const bnum = Number(bn);
  if (Number.isFinite(anum) && Number.isFinite(bnum)) return anum - bnum;
  return a < b ? -1 : 1;
}

export function pickPrimary(links: ReadonlyArray<ExtractedLink>): string | undefined {
  if (links.length === 0) return undefined;
  const byKey = new Map<string, Aggregate>();
  for (const l of links) {
    const existing = byKey.get(l.issueKey);
    const rank = SOURCE_RANK[l.source];
    if (existing) {
      existing.count += 1;
      if (rank < existing.minSourceRank) existing.minSourceRank = rank;
    } else {
      byKey.set(l.issueKey, { issueKey: l.issueKey, minSourceRank: rank, count: 1 });
    }
  }
  const aggregates = Array.from(byKey.values());
  aggregates.sort((a, b) => {
    if (a.minSourceRank !== b.minSourceRank) return a.minSourceRank - b.minSourceRank;
    if (a.count !== b.count) return b.count - a.count;
    return numericAwareCompare(a.issueKey, b.issueKey);
  });
  return aggregates[0]?.issueKey;
}
