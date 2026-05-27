import { and, eq, gt, gte, isNotNull, lt, sql } from 'drizzle-orm';
import type { Config } from '../config/schema.js';
import type { Db } from '../db/client.js';
import {
  ghDeploymentStatuses,
  ghDeployments,
  ghPullRequests,
  ghRepositories,
} from '../db/schema.js';

export type DeploySource = 'deployments-api' | 'default-branch-merges' | 'release-tags' | 'none';

export interface DeployEvent {
  ts: string;
  sha: string;
  source: DeploySource;
  rawId: string;
}

export interface DeployResolution {
  events: DeployEvent[];
  source: DeploySource;
  reason?: string;
}

export interface DeployScope {
  repoFullName: string;
  from: string;
  to: string;
}

export async function resolveDeployEvents(
  db: Db,
  scope: DeployScope,
  cfg?: Config,
): Promise<DeployResolution> {
  const repoRow = await db
    .select({ id: ghRepositories.id, defaultBranch: ghRepositories.defaultBranch })
    .from(ghRepositories)
    .where(eq(ghRepositories.fullName, scope.repoFullName))
    .limit(1);
  const repo = repoRow[0];
  if (!repo) {
    return { events: [], source: 'none', reason: 'repo not synced' };
  }

  const preferredStrategy = cfg?.deploy.find((d) => d.repo === scope.repoFullName)?.strategy;

  const strategies: DeploySource[] = preferredStrategy
    ? [preferredStrategy, 'deployments-api', 'default-branch-merges', 'release-tags']
    : ['deployments-api', 'default-branch-merges', 'release-tags'];

  const tried: DeploySource[] = [];
  for (const strategy of Array.from(new Set(strategies))) {
    tried.push(strategy);
    const events = await eventsForStrategy(db, repo.id, repo.defaultBranch, scope, strategy);
    if (events.length > 0) {
      return { events, source: strategy };
    }
  }

  return { events: [], source: 'none', reason: `tried: ${tried.join(',')}` };
}

async function eventsForStrategy(
  db: Db,
  repoId: number,
  defaultBranch: string,
  scope: DeployScope,
  strategy: DeploySource,
): Promise<DeployEvent[]> {
  switch (strategy) {
    case 'deployments-api': {
      const rows = await db
        .select({
          sha: ghDeployments.sha,
          ts: ghDeploymentStatuses.createdAt,
          id: ghDeploymentStatuses.id,
        })
        .from(ghDeploymentStatuses)
        .innerJoin(ghDeployments, eq(ghDeploymentStatuses.deploymentId, ghDeployments.id))
        .where(
          and(
            eq(ghDeployments.repoId, repoId),
            eq(ghDeploymentStatuses.state, 'success'),
            isNotNull(ghDeploymentStatuses.createdAt),
            gte(ghDeploymentStatuses.createdAt, scope.from),
            lt(ghDeploymentStatuses.createdAt, scope.to),
          ),
        )
        .orderBy(ghDeploymentStatuses.createdAt);
      return rows
        .filter((r): r is typeof r & { ts: string } => Boolean(r.ts))
        .map((r) => ({
          ts: r.ts,
          sha: r.sha,
          source: 'deployments-api' as const,
          rawId: String(r.id),
        }));
    }
    case 'default-branch-merges': {
      // A PR merged into default branch is our proxy. Use gh_pull_requests.
      const rows = await db
        .select({
          sha: ghPullRequests.mergeCommitSha,
          ts: ghPullRequests.mergedAt,
          id: ghPullRequests.id,
        })
        .from(ghPullRequests)
        .where(
          and(
            eq(ghPullRequests.repoId, repoId),
            eq(ghPullRequests.baseRef, defaultBranch),
            eq(ghPullRequests.merged, true),
            isNotNull(ghPullRequests.mergedAt),
            gte(ghPullRequests.mergedAt, scope.from),
            lt(ghPullRequests.mergedAt, scope.to),
          ),
        )
        .orderBy(ghPullRequests.mergedAt);
      return rows
        .filter((r): r is { sha: string; ts: string; id: number } => Boolean(r.sha && r.ts))
        .map((r) => ({
          ts: r.ts,
          sha: r.sha,
          source: 'default-branch-merges' as const,
          rawId: String(r.id),
        }));
    }
    case 'release-tags': {
      // We don't sync releases in v1 — signal unavailable.
      void db;
      void scope;
      return [];
    }
    case 'none': {
      return [];
    }
  }
}

// Keep these handy for downstream metrics SQL
export { and, eq, gt, gte, isNotNull, lt, sql };
