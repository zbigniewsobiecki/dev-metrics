import { eq, isNotNull } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { jiraUsers, userMapping, users } from '../db/schema.js';

export async function runAutoMatch(db: Db): Promise<{ matched: number; skipped: number }> {
  let matched = 0;
  let skipped = 0;
  const ghUsers = await db
    .select({ id: users.id, email: users.email, login: users.login })
    .from(users)
    .where(isNotNull(users.email));

  for (const gh of ghUsers) {
    if (!gh.email) continue;
    const lowered = gh.email.toLowerCase();
    const existing = await db
      .select({ verified: userMapping.verified })
      .from(userMapping)
      .where(eq(userMapping.githubUserId, gh.id))
      .limit(1);
    if (existing[0]?.verified) {
      skipped += 1;
      continue;
    }
    const [jira] = await db
      .select({ accountId: jiraUsers.accountId })
      .from(jiraUsers)
      .where(eq(jiraUsers.emailAddress, lowered))
      .limit(1);
    if (!jira) continue;
    await db
      .insert(userMapping)
      .values({
        githubUserId: gh.id,
        jiraAccountId: jira.accountId,
        confidence: 'email-exact',
        verified: false,
      })
      .onConflictDoUpdate({
        target: userMapping.githubUserId,
        set: { jiraAccountId: jira.accountId, confidence: 'email-exact' },
      });
    matched += 1;
  }
  return { matched, skipped };
}
