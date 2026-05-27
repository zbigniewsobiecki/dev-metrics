import type { Db } from '../db/client.js';
import { jiraProjects } from '../db/schema.js';

/*
 * Jira-project allowlist: the set of uppercased project-key prefixes that
 * the link extractor is allowed to accept. Adding a project to sync widens
 * coverage; removing one narrows it (plus explicit cleanup via
 * `maintenance cleanup-orphan-links`).
 *
 * Two loaders: `allowlistFromProjects` for sync (operator-configured, no
 * DB dependency — avoids the race where GitHub sync reads the table before
 * Jira sync has inserted projects on a fresh DB), and `loadAllowlist` for
 * maintenance (DB is already populated when maintenance runs).
 */
export function allowlistFromProjects(projects: readonly string[]): ReadonlySet<string> {
  return new Set(projects.map((p) => p.toUpperCase()));
}

export async function loadAllowlist(db: Db): Promise<ReadonlySet<string>> {
  const rows = await db.select({ key: jiraProjects.key }).from(jiraProjects);
  return new Set(rows.map((r) => r.key.toUpperCase()));
}
