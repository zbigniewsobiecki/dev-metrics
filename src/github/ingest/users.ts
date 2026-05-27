import { and, eq, isNull, ne } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { users } from '../../db/schema.js';
import { createChildLogger } from '../../util/logger.js';
import { type ProgressSink, withProgress } from '../../util/progress.js';
import type { GitHubOctokit } from '../client.js';

const log = createChildLogger({ component: 'gh-ingest-users' });

export interface GitHubUserShape {
  id?: number;
  login?: string;
  type?: string;
  name?: string | null;
  email?: string | null;
  [key: string]: unknown;
}

export async function upsertUser(
  db: Db,
  apiUser: GitHubUserShape | null | undefined,
): Promise<number | null> {
  if (!apiUser || typeof apiUser.id !== 'number' || !apiUser.login) {
    return null;
  }
  const type = apiUser.type ?? (apiUser.login.endsWith('[bot]') ? 'Bot' : 'User');
  await db
    .insert(users)
    .values({
      id: apiUser.id,
      login: apiUser.login,
      type,
      name: apiUser.name ?? null,
      email: apiUser.email ?? null,
      rawJson: JSON.stringify(apiUser),
    })
    .onConflictDoUpdate({
      target: users.id,
      set: {
        login: apiUser.login,
        type,
        // only overwrite name/email when the incoming value is non-null,
        // preserving data from richer earlier fetches.
        ...(apiUser.name != null ? { name: apiUser.name } : {}),
        ...(apiUser.email != null ? { email: apiUser.email } : {}),
        rawJson: JSON.stringify(apiUser),
      },
    });
  return apiUser.id;
}

export function isBotLogin(login: string): boolean {
  return login.endsWith('[bot]') || login === 'dependabot' || login === 'renovate';
}

/**
 * For every non-bot user in the local DB without an email, call
 * `GET /users/{username}` to populate it. The PRs/commits endpoints don't
 * include email on user objects; this fills the gap so the GitHub ↔ Jira
 * email-based auto-match in `runAutoMatch` has something to match against.
 *
 * Best-effort: GitHub returns email only when the user has set it public; many
 * users will still come back with email=null. We log the hit rate so operators
 * understand the cap.
 */
export async function backfillUserEmails(
  client: GitHubOctokit,
  db: Db,
  progress?: ProgressSink,
): Promise<{ requested: number; emailsFound: number }> {
  const candidates = await db
    .select({ id: users.id, login: users.login })
    .from(users)
    .where(and(isNull(users.email), ne(users.type, 'Bot')));

  let emailsFound = 0;
  await withProgress(
    progress,
    'gh-user-emails',
    candidates.length,
    'GitHub user email backfill',
    async (tick) => {
      for (const u of candidates) {
        try {
          const resp = await client.request('GET /users/{username}', { username: u.login });
          const email = (resp.data as { email?: string | null }).email ?? null;
          const name = (resp.data as { name?: string | null }).name ?? null;
          if (email || name) {
            await db
              .update(users)
              .set({
                ...(email ? { email } : {}),
                ...(name ? { name } : {}),
              })
              .where(eq(users.id, u.id));
            if (email) emailsFound += 1;
          }
        } catch (err) {
          log.debug({ err, login: u.login }, 'user not found (likely deleted)');
        }
        tick();
      }
    },
  );
  return { requested: candidates.length, emailsFound };
}
