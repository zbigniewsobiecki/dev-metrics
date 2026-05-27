import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { jiraIssueChangelog, jiraIssues, jiraProjects } from '../db/schema.js';
import { computeQuality } from './quality.js';
import type { MetricScope } from './scope.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-quality-'));
  await runMigrations(join(dir, 't.db'));
  h = await openDatabase(join(dir, 't.db'));
  await h.db.insert(jiraProjects).values({ id: 'P1', key: 'P1', name: 'P1', rawJson: '{}' });
});
afterEach(() => h.close());

const scope = (overrides: Partial<MetricScope> = {}): MetricScope => ({
  from: '2026-01-01T00:00:00.000Z',
  to: '2026-12-31T00:00:00.000Z',
  jiraProjects: ['P1'],
  ...overrides,
});

async function seedDoneIssue(
  id: string,
  statusName: string | null = 'Done',
): Promise<void> {
  await h.db.insert(jiraIssues).values({
    id,
    key: `P1-${id}`,
    projectId: 'P1',
    issuetype: 'Bug',
    statusName,
    statusCategoryKey: 'done',
    created: '2026-04-01T00:00:00.000Z',
    updated: '2026-04-10T00:00:00.000Z',
    resolutiondate: '2026-04-10T00:00:00.000Z',
    rawJson: '{}',
  });
}

/** Seed a "dictionary" issue so the reopen detector can learn
 *  statusName → statusCategory for that status value. Not resolved. */
async function seedStatusReference(
  id: string,
  statusName: string,
  statusCategoryKey: 'new' | 'indeterminate' | 'done',
): Promise<void> {
  await h.db.insert(jiraIssues).values({
    id,
    key: `P1-${id}`,
    projectId: 'P1',
    issuetype: 'Task',
    statusName,
    statusCategoryKey,
    created: '2026-04-01T00:00:00.000Z',
    updated: '2026-04-01T00:00:00.000Z',
    resolutiondate: null,
    rawJson: '{}',
  });
}

async function seedStatusChange(
  issueId: string,
  tag: string,
  fromString: string,
  toString: string,
): Promise<void> {
  await h.db.insert(jiraIssueChangelog).values({
    id: `${issueId}-${tag}`,
    issueId,
    created: '2026-04-05T00:00:00.000Z',
    itemsJson: JSON.stringify([{ field: 'status', fromString, toString }]),
    rawJson: '{}',
  });
}

describe('computeQuality — reopenRate', () => {
  it('falls back to all projects when scope.jiraProjects is omitted', async () => {
    await seedDoneIssue('I1');
    await seedStatusChange('I1', 'T1', 'Done', 'In Progress');

    const r = await computeQuality(h.db, scope({ jiraProjects: undefined }));
    expect(r.reopenRate.value).not.toBeNull();
    expect(r.reopenRate.total).toBe(1);
    expect(r.reopenRate.reopened).toBe(1);
  });

  it('counts an issue as reopened exactly once even with multiple done→active transitions', async () => {
    await seedDoneIssue('I1');
    // Two separate reopen events on the same issue.
    await seedStatusChange('I1', 'T1', 'Done', 'In Progress');
    await seedStatusChange('I1', 'T2', 'Resolved', 'To Do');

    const r = await computeQuality(h.db, scope());
    expect(r.reopenRate.reopened).toBe(1);
    expect(r.reopenRate.total).toBe(1);
  });

  it('does not count transitions between two terminal states as a reopen', async () => {
    await seedDoneIssue('I1');
    // Done → Won't Do — both terminal; should NOT be a reopen.
    await seedStatusChange('I1', 'T1', 'Done', "Won't Do");

    const r = await computeQuality(h.db, scope());
    expect(r.reopenRate.reopened).toBe(0);
    expect(r.reopenRate.total).toBe(1);
  });

  it('counts Done → In Progress as a reopen', async () => {
    await seedDoneIssue('I1');
    await seedStatusChange('I1', 'T1', 'Done', 'In Progress');

    const r = await computeQuality(h.db, scope());
    expect(r.reopenRate.reopened).toBe(1);
    expect(r.reopenRate.total).toBe(1);
    expect(r.reopenRate.value).toBe(1);
  });

  it('returns reopen_rate as null when there are no resolved issues in scope', async () => {
    const r = await computeQuality(h.db, scope());
    expect(r.reopenRate.value).toBeNull();
    expect(r.reopenRate.total).toBe(0);
  });

  it("does NOT count forward progression in a custom workflow where 'Done' is not the terminal state (e.g. Acme's Done → QA PRODUCTION)", async () => {
    // Acme-style workflow: `Done` statusName belongs to statusCategory=indeterminate
    // (team's "Done" means "dev-complete, still needs prod QA"); `Archive` is terminal.
    await seedStatusReference('REF-DONE', 'Done', 'indeterminate');
    await seedStatusReference('REF-QAP', 'QA PRODUCTION', 'indeterminate');
    await seedStatusReference('REF-ARCH', 'Archive', 'done');

    // Resolved issue that went Done → QA PRODUCTION. Both are indeterminate for Acme.
    // Issue ends resolved at statusCategory=done (statusName='Archive').
    await seedDoneIssue('I1', 'Archive');
    await seedStatusChange('I1', 'T1', 'Done', 'QA PRODUCTION');

    const r = await computeQuality(h.db, scope());
    expect(r.reopenRate.reopened).toBe(0);
    expect(r.reopenRate.total).toBe(1);
  });

  it('DOES count a transition from a done-category status to a non-done-category status', async () => {
    // Default-Jira vocabulary: `Done` is in category=done; `In Progress` is indeterminate.
    await seedStatusReference('REF-DONE', 'Done', 'done');
    await seedStatusReference('REF-INP', 'In Progress', 'indeterminate');

    await seedDoneIssue('I1', 'Done');
    await seedStatusChange('I1', 'T1', 'Done', 'In Progress');

    const r = await computeQuality(h.db, scope());
    expect(r.reopenRate.reopened).toBe(1);
  });
});
