import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from './client.js';
import { runMigrations } from './migrate.js';
import { normalizeTimestamps } from './normalize-timestamps.js';
import {
  jiraComments,
  jiraIssueChangelog,
  jiraIssues,
  jiraProjects,
  jiraSprints,
  jiraWorklogs,
} from './schema.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-norm-'));
  await runMigrations(join(dir, 't.db'));
  h = await openDatabase(join(dir, 't.db'));
  // Seed a project so jira_issues FK passes.
  await h.db.insert(jiraProjects).values({
    id: 'P1',
    key: 'P1',
    name: 'Project 1',
    rawJson: '{}',
  });
});

describe('normalizeTimestamps', () => {
  it('rewrites stringified epoch-ms in jira_issue_changelog.created', async () => {
    await h.db.insert(jiraIssues).values({
      id: 'I1',
      key: 'P1-1',
      projectId: 'P1',
      created: '2026-04-17T10:00:00.000Z',
      updated: '2026-04-17T10:00:00.000Z',
      rawJson: '{}',
    });
    await h.db.insert(jiraIssueChangelog).values({
      id: 'CL1',
      issueId: 'I1',
      created: '1563269902778', // legacy epoch-ms string
      itemsJson: '[]',
      rawJson: '{}',
    });

    const summary = await normalizeTimestamps(h.db);
    const cl = summary.find((s) => s.table === 'jira_issue_changelog' && s.column === 'created');
    expect(cl?.rewritten).toBe(1);

    const [row] = await h.db
      .select({ created: jiraIssueChangelog.created })
      .from(jiraIssueChangelog)
      .where(eq(jiraIssueChangelog.id, 'CL1'));
    expect(row?.created).toBe('2019-07-16T09:38:22.778Z');
  });

  it('rewrites +offset ISO in jira_issues.updated', async () => {
    await h.db.insert(jiraIssues).values({
      id: 'I2',
      key: 'P1-2',
      projectId: 'P1',
      created: '2026-04-17T10:00:00.000Z',
      updated: '2026-04-17T12:00:00.000+0200', // legacy +0200
      rawJson: '{}',
    });

    await normalizeTimestamps(h.db);

    const [row] = await h.db
      .select({ updated: jiraIssues.updated })
      .from(jiraIssues)
      .where(eq(jiraIssues.id, 'I2'));
    expect(row?.updated).toBe('2026-04-17T10:00:00.000Z');
  });

  it('leaves canonical values alone (idempotent)', async () => {
    await h.db.insert(jiraIssues).values({
      id: 'I3',
      key: 'P1-3',
      projectId: 'P1',
      created: '2026-04-17T10:00:00.000Z',
      updated: '2026-04-17T10:00:00.000Z',
      rawJson: '{}',
    });

    const first = await normalizeTimestamps(h.db);
    const second = await normalizeTimestamps(h.db);

    const updFirst = first.find((s) => s.table === 'jira_issues' && s.column === 'updated');
    const updSecond = second.find((s) => s.table === 'jira_issues' && s.column === 'updated');
    expect(updFirst?.rewritten).toBe(0);
    expect(updSecond?.rewritten).toBe(0);
  });

  it('handles all timestamp columns across the 5 tables', async () => {
    await h.db.insert(jiraIssues).values({
      id: 'I4',
      key: 'P1-4',
      projectId: 'P1',
      created: '2026-04-17T12:00:00+0200',
      updated: '2026-04-17T12:00:00+0200',
      resolutiondate: '2026-04-17T12:00:00+0200',
      rawJson: '{}',
    });
    await h.db.insert(jiraComments).values({
      id: 'C1',
      issueId: 'I4',
      created: '2026-04-17T12:00:00+0200',
      updated: '2026-04-17T12:00:00+0200',
      rawJson: '{}',
    });
    await h.db.insert(jiraWorklogs).values({
      id: 'W1',
      issueId: 'I4',
      created: '2026-04-17T12:00:00+0200',
      updated: '2026-04-17T12:00:00+0200',
      started: '2026-04-17T12:00:00+0200',
      rawJson: '{}',
    });
    await h.db.insert(jiraSprints).values({
      id: 1,
      name: 's1',
      startDate: '2026-04-17T12:00:00+0200',
      endDate: '2026-04-17T13:00:00+0200',
      completeDate: '2026-04-17T13:30:00+0200',
      createdDate: '2026-04-10T10:00:00+0200',
      rawJson: '{}',
    });

    const summary = await normalizeTimestamps(h.db);
    const totalRewritten = summary.reduce((a, s) => a + s.rewritten, 0);
    // 3 (issues) + 2 (comments) + 3 (worklogs) + 4 (sprints) = 12
    expect(totalRewritten).toBe(12);
  });

  it('does not break on unparseable values (skips, not throws)', async () => {
    await h.db.insert(jiraIssues).values({
      id: 'I5',
      key: 'P1-5',
      projectId: 'P1',
      created: 'not-a-date-at-all',
      updated: '2026-04-17T10:00:00.000Z',
      rawJson: '{}',
    });
    await expect(normalizeTimestamps(h.db)).resolves.toBeDefined();
  });

  it('parameterized binding survives values that look like SQL', async () => {
    // If the rewrite code interpolated `normalized` directly, an apostrophe
    // would break the SQL. Canonical ISO doesn't contain apostrophes, so this
    // is mostly a guard against a future regression in the SQL builder use.
    await h.db.insert(jiraIssues).values({
      id: "I6'; DROP TABLE jira_issues; --",
      key: 'P1-6',
      projectId: 'P1',
      created: '2026-04-17T10:00:00.000Z',
      updated: '2026-04-17T12:00:00+0200',
      rawJson: '{}',
    });

    await normalizeTimestamps(h.db);

    // jira_issues table should still exist; row should still be present with normalized value.
    const [row] = await h.db
      .select({ updated: jiraIssues.updated })
      .from(jiraIssues)
      .where(eq(jiraIssues.id, "I6'; DROP TABLE jira_issues; --"));
    expect(row?.updated).toBe('2026-04-17T10:00:00.000Z');
  });
});
