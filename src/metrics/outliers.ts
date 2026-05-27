import { and, eq, gte, inArray, isNotNull, lt, lte, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import {
  ghPullRequests,
  ghRepositories,
  jiraIssueChangelog,
  jiraIssues,
  jiraProjects,
} from '../db/schema.js';
import { percentiles } from './distributions.js';
import type { MetricScope } from './scope.js';
import { resolveTeamUserIds } from './team-scope.js';

/** Cohorts smaller than this can't produce a reliable P95 — skip. */
const MIN_COHORT_FOR_P95 = 5;

export interface OutlierPr {
  id: number;
  number: number;
  repo: string;
  title: string;
  metric: number;
  kind: 'size' | 'age';
}

export interface OutlierTicket {
  id: string;
  key: string;
  project: string;
  metric: number;
  kind: 'cycle' | 'hops';
}

export interface OutliersResult {
  prSize: OutlierPr[];
  prAge: OutlierPr[];
  ticketCycle: OutlierTicket[];
  ticketHops: OutlierTicket[];
}

export async function computeOutliers(db: Db, scope: MetricScope): Promise<OutliersResult> {
  const repoRows = scope.repos?.length
    ? await db.select().from(ghRepositories).where(inArray(ghRepositories.fullName, scope.repos))
    : await db.select().from(ghRepositories);
  const repoIds = repoRows.map((r) => r.id);
  const repoNameById = new Map(repoRows.map((r) => [r.id, r.fullName]));

  const teamIds = await resolveTeamUserIds(db, scope.team);
  const teamFilterMatchesNothing = teamIds && teamIds.githubUserIds.length === 0;

  // PR size outliers — additions+deletions > P95
  let prSize: OutlierPr[] = [];
  if (repoIds.length > 0 && !teamFilterMatchesNothing) {
    const sizeConds = [
      inArray(ghPullRequests.repoId, repoIds),
      isNotNull(ghPullRequests.mergedAt),
      gte(ghPullRequests.mergedAt, scope.from),
      lt(ghPullRequests.mergedAt, scope.to),
    ];
    if (teamIds) sizeConds.push(inArray(ghPullRequests.userId, teamIds.githubUserIds));
    const prs = await db
      .select({
        id: ghPullRequests.id,
        number: ghPullRequests.number,
        repoId: ghPullRequests.repoId,
        title: ghPullRequests.title,
        additions: ghPullRequests.additions,
        deletions: ghPullRequests.deletions,
      })
      .from(ghPullRequests)
      .where(and(...sizeConds));
    const sizes = prs.map((p) => (p.additions ?? 0) + (p.deletions ?? 0));
    const p95 = percentiles(sizes).p95 ?? 0;
    prSize = prs
      .filter((p) => (p.additions ?? 0) + (p.deletions ?? 0) > p95)
      .map((p) => ({
        id: p.id,
        number: p.number,
        repo: repoNameById.get(p.repoId) ?? `repo#${p.repoId}`,
        title: p.title,
        metric: (p.additions ?? 0) + (p.deletions ?? 0),
        kind: 'size' as const,
      }))
      .sort((a, b) => b.metric - a.metric)
      .slice(0, 50);
  }

  // PR age — open PRs stale longer than a hard 14d default (configurable later)
  let prAge: OutlierPr[] = [];
  if (repoIds.length > 0 && !teamFilterMatchesNothing) {
    const cutoff = new Date(Date.now() - 14 * 86400 * 1000).toISOString();
    const ageConds = [
      inArray(ghPullRequests.repoId, repoIds),
      eq(ghPullRequests.state, 'open'),
      lt(ghPullRequests.updatedAt, cutoff),
    ];
    if (teamIds) ageConds.push(inArray(ghPullRequests.userId, teamIds.githubUserIds));
    const open = await db
      .select({
        id: ghPullRequests.id,
        number: ghPullRequests.number,
        repoId: ghPullRequests.repoId,
        title: ghPullRequests.title,
        updatedAt: ghPullRequests.updatedAt,
      })
      .from(ghPullRequests)
      .where(and(...ageConds))
      .orderBy(ghPullRequests.updatedAt)
      .limit(50);
    prAge = open.map((p) => ({
      id: p.id,
      number: p.number,
      repo: repoNameById.get(p.repoId) ?? `repo#${p.repoId}`,
      title: p.title,
      metric: (Date.now() - new Date(p.updatedAt).getTime()) / 86400000,
      kind: 'age' as const,
    }));
  }

  // Ticket cycle outliers — cycle_time > P95(cohort per issuetype)
  const ticketCycle: OutlierTicket[] = [];
  const jiraTeamFilterEmpty = teamIds && teamIds.jiraAccountIds.length === 0;
  if (scope.jiraProjects?.length && !jiraTeamFilterEmpty) {
    const projs = await db
      .select({ id: jiraProjects.id, key: jiraProjects.key })
      .from(jiraProjects)
      .where(inArray(jiraProjects.key, scope.jiraProjects));
    const projectMap = new Map(projs.map((p) => [p.id, p.key]));
    const projectIds = projs.map((p) => p.id);
    if (projectIds.length > 0) {
      const issueConds = [
        inArray(jiraIssues.projectId, projectIds),
        eq(jiraIssues.statusCategoryKey, 'done'),
        isNotNull(jiraIssues.resolutiondate),
        gte(jiraIssues.resolutiondate, scope.from),
        lt(jiraIssues.resolutiondate, scope.to),
      ];
      if (teamIds) issueConds.push(inArray(jiraIssues.assigneeAccountId, teamIds.jiraAccountIds));
      const issues = await db
        .select({
          id: jiraIssues.id,
          key: jiraIssues.key,
          projectId: jiraIssues.projectId,
          issuetype: jiraIssues.issuetype,
          created: jiraIssues.created,
          resolutiondate: jiraIssues.resolutiondate,
        })
        .from(jiraIssues)
        .where(and(...issueConds));
      const byType = new Map<
        string,
        Array<{ id: string; key: string; projectId: string; cycle: number }>
      >();
      for (const iss of issues) {
        if (!iss.resolutiondate) continue;
        const cycle =
          (new Date(iss.resolutiondate).getTime() - new Date(iss.created).getTime()) / 86400000;
        const key = iss.issuetype ?? 'Other';
        const list = byType.get(key) ?? [];
        list.push({ id: iss.id, key: iss.key, projectId: iss.projectId, cycle });
        byType.set(key, list);
      }
      for (const [, list] of byType) {
        const p95 = percentiles(list.map((x) => x.cycle)).p95 ?? 0;
        for (const item of list.filter((x) => x.cycle > p95)) {
          ticketCycle.push({
            id: item.id,
            key: item.key,
            project: projectMap.get(item.projectId) ?? '',
            metric: item.cycle,
            kind: 'cycle',
          });
        }
      }
      ticketCycle.sort((a, b) => b.metric - a.metric);
      ticketCycle.splice(50);
    }
  }

  // Status-hop outliers — issues whose number of status transitions exceeds
  // the cohort P95 for their issue type. Surfaces "ping-pong" tickets.
  const ticketHops = await computeStatusHopOutliers(db, scope, teamIds);

  return { prSize, prAge, ticketCycle, ticketHops };
}

async function computeStatusHopOutliers(
  db: Db,
  scope: MetricScope,
  teamIds: { jiraAccountIds: string[] } | null,
): Promise<OutlierTicket[]> {
  const jiraTeamFilterEmpty = teamIds && teamIds.jiraAccountIds.length === 0;
  if (!scope.jiraProjects?.length || jiraTeamFilterEmpty) return [];

  const projs = await db
    .select({ id: jiraProjects.id, key: jiraProjects.key })
    .from(jiraProjects)
    .where(inArray(jiraProjects.key, scope.jiraProjects));
  const projectMap = new Map(projs.map((p) => [p.id, p.key]));
  const projectIds = projs.map((p) => p.id);
  if (projectIds.length === 0) return [];

  const issueConds = [
    inArray(jiraIssues.projectId, projectIds),
    lte(jiraIssues.created, scope.to),
    gte(jiraIssues.updated, scope.from),
  ];
  if (teamIds) issueConds.push(inArray(jiraIssues.assigneeAccountId, teamIds.jiraAccountIds));
  const issues = await db
    .select({
      id: jiraIssues.id,
      key: jiraIssues.key,
      projectId: jiraIssues.projectId,
      issuetype: jiraIssues.issuetype,
    })
    .from(jiraIssues)
    .where(and(...issueConds));
  if (issues.length === 0) return [];

  // Pull all changelog entries that contain a status transition for these issues.
  const issueIds = issues.map((i) => i.id);
  const changelogRows = await db
    .select({
      issueId: jiraIssueChangelog.issueId,
      itemsJson: jiraIssueChangelog.itemsJson,
    })
    .from(jiraIssueChangelog)
    .where(
      and(
        inArray(jiraIssueChangelog.issueId, issueIds),
        sql`${jiraIssueChangelog.itemsJson} LIKE '%"field":"status"%'`,
      ),
    );
  const transitionsPerIssue = new Map<string, number>();
  for (const cl of changelogRows) {
    let items: Array<{ field?: string }> = [];
    try {
      items = JSON.parse(cl.itemsJson);
    } catch {
      continue;
    }
    let count = 0;
    for (const item of items) if (item.field === 'status') count += 1;
    if (count > 0) {
      transitionsPerIssue.set(cl.issueId, (transitionsPerIssue.get(cl.issueId) ?? 0) + count);
    }
  }

  // Group transitions by issuetype cohort, compute P95 per cohort, surface
  // issues exceeding it.
  const byType = new Map<
    string,
    Array<{ id: string; key: string; projectId: string; transitions: number }>
  >();
  for (const iss of issues) {
    const transitions = transitionsPerIssue.get(iss.id) ?? 0;
    const type = iss.issuetype ?? 'Other';
    const list = byType.get(type) ?? [];
    list.push({ id: iss.id, key: iss.key, projectId: iss.projectId, transitions });
    byType.set(type, list);
  }

  const out: OutlierTicket[] = [];
  for (const [, list] of byType) {
    if (list.length < MIN_COHORT_FOR_P95) continue;
    const p95 = percentiles(list.map((x) => x.transitions)).p95 ?? 0;
    for (const item of list.filter((x) => x.transitions > p95)) {
      out.push({
        id: item.id,
        key: item.key,
        project: projectMap.get(item.projectId) ?? '',
        metric: item.transitions,
        kind: 'hops',
      });
    }
  }
  out.sort((a, b) => b.metric - a.metric);
  return out.slice(0, 50);
}
