import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { jiraIssueChangelog, jiraIssues, jiraProjects } from '../db/schema.js';
import { computeOutliers } from './outliers.js';
import type { MetricScope } from './scope.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-outliers-'));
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

async function seedIssue(id: string, key: string, issuetype: string): Promise<void> {
  await h.db.insert(jiraIssues).values({
    id,
    key,
    projectId: 'P1',
    issuetype,
    statusId: '3',
    statusCategoryKey: 'done',
    created: '2026-04-01T00:00:00.000Z',
    updated: '2026-04-15T00:00:00.000Z',
    resolutiondate: '2026-04-15T00:00:00.000Z',
    rawJson: '{}',
  });
}

async function seedTransitions(issueId: string, count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    await h.db.insert(jiraIssueChangelog).values({
      id: `${issueId}-T${i}`,
      issueId,
      created: `2026-04-${String(2 + i).padStart(2, '0')}T00:00:00.000Z`,
      itemsJson: JSON.stringify([{ field: 'status', from: '1', to: '2' }]),
      rawJson: '{}',
    });
  }
}

describe('computeOutliers — ticketHops (status-hop outliers)', () => {
  it('surfaces issues whose transition count exceeds the cohort P95 for their issue type', async () => {
    // Seed 20 Bug issues with transition counts varying from 1..20.
    for (let i = 1; i <= 20; i++) {
      await seedIssue(`BUG-${i}`, `P1-${i}`, 'Bug');
      await seedTransitions(`BUG-${i}`, i);
    }
    // Seed 1 super-noisy Story issue with 50 transitions — its own cohort, n=1, should not surface.
    await seedIssue('STORY-1', 'P1-100', 'Story');
    await seedTransitions('STORY-1', 50);

    const r = await computeOutliers(h.db, scope());
    // P95 of 1..20 ≈ 19. So issue with 20 transitions should be the only Bug outlier.
    expect(r.ticketHops.length).toBeGreaterThanOrEqual(1);
    const bugOutliers = r.ticketHops.filter((t) => t.kind === 'hops' && t.id.startsWith('BUG'));
    expect(bugOutliers.length).toBeGreaterThanOrEqual(1);
    // The 20-transition bug must be in the list.
    expect(bugOutliers.some((b) => b.id === 'BUG-20')).toBe(true);
  });

  it('skips cohorts with fewer than 5 issues (P95 unreliable)', async () => {
    await seedIssue('TASK-1', 'P1-200', 'Task');
    await seedTransitions('TASK-1', 100);
    const r = await computeOutliers(h.db, scope());
    const taskOutliers = r.ticketHops.filter((t) => t.id.startsWith('TASK'));
    expect(taskOutliers).toHaveLength(0);
  });
});
