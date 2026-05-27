import { eq, sql } from 'drizzle-orm';
import type { Config, TeamConfig, TeamMember } from '../config/schema.js';
import type { Db } from '../db/client.js';
import { teamMembers, teams, userMapping, users } from '../db/schema.js';
import { createChildLogger } from '../util/logger.js';

// better-sqlite3 transactions are sync-only; we use explicit BEGIN/COMMIT/ROLLBACK
// (same pattern as src/db/prune.ts) to wrap delete+insert atomically.

const log = createChildLogger({ component: 'seed-teams' });

export interface SeedTeamsResult {
  teams: number;
  membersResolved: number;
  membersUnresolved: number;
}

/**
 * Materialize `cfg.teams[]` into the `teams` and `team_members` tables.
 * Idempotent: each team's members are replaced (delete-then-insert) so removed
 * members disappear from the DB. Members are resolved in this priority:
 *   1. githubLogin (exact match on users.login)
 *   2. email (case-insensitive on users.email)
 *   3. jiraAccountId (joined via user_mapping → users.id)
 * Unresolvable members are logged and skipped, NOT errors — operators may
 * configure team rosters before all GitHub/Jira users have been ingested.
 */
export async function seedTeams(db: Db, cfg: Config): Promise<SeedTeamsResult> {
  const result: SeedTeamsResult = { teams: 0, membersResolved: 0, membersUnresolved: 0 };
  for (const t of cfg.teams ?? []) {
    const teamId = await upsertTeam(db, t);

    // Resolve members BEFORE the tx so DB lookups don't race the BEGIN; the tx
    // wraps only the destructive delete+insert. A killed process mid-tx will
    // ROLLBACK and leave the prior roster intact.
    const resolved: number[] = [];
    for (const m of t.members ?? []) {
      const userId = await resolveMember(db, m);
      if (userId == null) {
        result.membersUnresolved += 1;
        log.warn(
          { team: t.name, member: m },
          'team member could not be resolved to a users.id (no matching githubLogin/email/jiraAccountId yet)',
        );
        continue;
      }
      resolved.push(userId);
    }

    await db.run(sql`BEGIN`);
    try {
      await db.delete(teamMembers).where(eq(teamMembers.teamId, teamId));
      for (const userId of resolved) {
        await db.insert(teamMembers).values({ teamId, userId }).onConflictDoNothing();
      }
      await db.run(sql`COMMIT`);
    } catch (err) {
      await db.run(sql`ROLLBACK`);
      throw err;
    }
    result.membersResolved += resolved.length;
    result.teams += 1;
  }
  return result;
}

async function upsertTeam(db: Db, t: TeamConfig): Promise<number> {
  const workingDaysJson = t.workingDays ? JSON.stringify(t.workingDays) : null;
  const workingHoursJson = t.workingHours ? JSON.stringify(t.workingHours) : null;
  const holidaysJson = t.holidays ? JSON.stringify(t.holidays) : null;
  await db
    .insert(teams)
    .values({
      name: t.name,
      timezone: t.timezone,
      workingDays: workingDaysJson,
      workingHours: workingHoursJson,
      holidaysJson,
    })
    .onConflictDoUpdate({
      target: teams.name,
      set: {
        timezone: t.timezone,
        workingDays: workingDaysJson,
        workingHours: workingHoursJson,
        holidaysJson,
      },
    });
  const [row] = await db
    .select({ id: teams.id })
    .from(teams)
    .where(eq(teams.name, t.name))
    .limit(1);
  if (!row) throw new Error(`failed to upsert team ${t.name}`);
  return row.id;
}

async function resolveMember(db: Db, m: TeamMember): Promise<number | null> {
  if (m.githubLogin) {
    const [row] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.login, m.githubLogin))
      .limit(1);
    if (row) return row.id;
  }
  if (m.email) {
    const lower = m.email.toLowerCase();
    const [row] = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = ${lower}`)
      .limit(1);
    if (row) return row.id;
  }
  if (m.jiraAccountId) {
    const [row] = await db
      .select({ id: users.id })
      .from(userMapping)
      .innerJoin(users, eq(userMapping.githubUserId, users.id))
      .where(eq(userMapping.jiraAccountId, m.jiraAccountId))
      .limit(1);
    if (row) return row.id;
  }
  return null;
}
