import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { teamMembers, teams, userMapping, users } from '../db/schema.js';

export interface TeamScopeIds {
  /** GitHub user ids — narrow tables that have a `userId` (PRs, reviews, comments). */
  githubUserIds: number[];
  /** Jira accountIds — narrow tables that key off `assigneeAccountId` / `reporterAccountId`. */
  jiraAccountIds: string[];
}

/**
 * Resolve the set of users belonging to a configured team.
 *
 * - Returns `null` ONLY when `teamName` is null/empty — no team filter requested.
 * - Returns `{ githubUserIds: [], jiraAccountIds: [] }` when the team is unknown
 *   OR known-but-empty. Both are "user asked to filter, no rows match" — callers
 *   must treat as "filter matches nothing" (return empty results), NOT as "no
 *   filter." Silently dropping the filter for unknown team names would show the
 *   user every author when they explicitly asked for a subset, which is worse
 *   than an empty result they can debug.
 */
export async function resolveTeamUserIds(
  db: Db,
  teamName: string | null | undefined,
): Promise<TeamScopeIds | null> {
  if (!teamName) return null;
  const [team] = await db
    .select({ id: teams.id })
    .from(teams)
    .where(eq(teams.name, teamName))
    .limit(1);
  if (!team) return { githubUserIds: [], jiraAccountIds: [] };

  const ghRows = await db
    .select({ id: users.id })
    .from(teamMembers)
    .innerJoin(users, eq(teamMembers.userId, users.id))
    .where(eq(teamMembers.teamId, team.id));

  const jiraRows = await db
    .select({ accountId: userMapping.jiraAccountId })
    .from(teamMembers)
    .innerJoin(userMapping, eq(teamMembers.userId, userMapping.githubUserId))
    .where(eq(teamMembers.teamId, team.id));

  return {
    githubUserIds: ghRows.map((r) => r.id),
    jiraAccountIds: jiraRows.map((r) => r.accountId).filter((a): a is string => a != null),
  };
}
