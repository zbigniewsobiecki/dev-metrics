import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { jiraIssues, jiraProjects, teamMembers, teams, userMapping, users } from '../db/schema.js';
import { computeCycleTimeByType } from './cycle-time-by-type.js';
import { computeFlow } from './flow.js';
import type { MetricScope } from './scope.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-cbt-'));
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

async function seed(
  id: string,
  type: string,
  cycleDays: number,
  assignee: string | null = null,
): Promise<void> {
  const created = '2026-04-01T00:00:00.000Z';
  const resolved = new Date(new Date(created).getTime() + cycleDays * 86400000).toISOString();
  await h.db.insert(jiraIssues).values({
    id,
    key: `P1-${id}`,
    projectId: 'P1',
    issuetype: type,
    statusCategoryKey: 'done',
    assigneeAccountId: assignee,
    created,
    updated: resolved,
    resolutiondate: resolved,
    rawJson: '{}',
  });
}

describe('computeCycleTimeByType', () => {
  it('returns top-N issue types by cohort size', async () => {
    // 6 distinct types; default topN=5 → smallest cohort dropped.
    for (let i = 0; i < 10; i++) await seed(`T${i}`, 'Task', 1);
    for (let i = 0; i < 8; i++) await seed(`B${i}`, 'Bug', 2);
    for (let i = 0; i < 6; i++) await seed(`S${i}`, 'Story', 3);
    for (let i = 0; i < 4; i++) await seed(`E${i}`, 'Epic', 4);
    for (let i = 0; i < 3; i++) await seed(`SUB${i}`, 'Sub-task', 5);
    await seed('SP1', 'Spike', 6); // n=1, smallest

    const r = await computeCycleTimeByType(h.db, scope());
    expect(r.perType).toHaveLength(5);
    const types = r.perType.map((p) => p.type);
    expect(types).not.toContain('Spike');
    // Ordered by n desc.
    expect(r.perType[0]?.type).toBe('Task');
    expect(r.perType[0]?.n).toBe(10);
  });

  it('each per-type distribution is independently computed', async () => {
    await seed('B1', 'Bug', 1);
    await seed('B2', 'Bug', 3);
    await seed('S1', 'Story', 5);
    await seed('S2', 'Story', 7);

    const r = await computeCycleTimeByType(h.db, scope());
    const bug = r.perType.find((p) => p.type === 'Bug');
    const story = r.perType.find((p) => p.type === 'Story');
    // sorted: bug=[1d, 3d] median=2d=172800s; story=[5d, 7d] median=6d=518400s
    expect(bug?.dist.p50).toBe(2 * 86400);
    expect(story?.dist.p50).toBe(6 * 86400);
  });

  it('respects topN parameter', async () => {
    for (let i = 0; i < 5; i++) await seed(`T${i}`, 'Task', 1);
    for (let i = 0; i < 3; i++) await seed(`B${i}`, 'Bug', 2);

    const r = await computeCycleTimeByType(h.db, scope(), 1);
    expect(r.perType).toHaveLength(1);
    expect(r.perType[0]?.type).toBe('Task');
  });

  it('team filter narrows by assigneeAccountId via user_mapping', async () => {
    await h.db.insert(users).values({ id: 1, login: 'alice', rawJson: '{}' });
    await h.db.insert(userMapping).values({
      githubUserId: 1,
      jiraAccountId: 'jira-alice',
      verified: true,
    });
    await h.db.insert(teams).values({ id: 1, name: 'platform', timezone: 'Etc/UTC' });
    await h.db.insert(teamMembers).values({ teamId: 1, userId: 1 });

    await seed('B1', 'Bug', 1, 'jira-alice');
    await seed('B2', 'Bug', 1, 'jira-bob');

    const r = await computeCycleTimeByType(h.db, scope({ team: 'platform' }));
    const bug = r.perType.find((p) => p.type === 'Bug');
    expect(bug?.n).toBe(1);
  });

  it('invariant: nTotal matches flow.cycleTime.n under the same scope (guards against handler asymmetry)', async () => {
    // Same seed — mix of types, all with resolutiondate set.
    for (let i = 0; i < 7; i++) await seed(`T${i}`, 'Task', 1);
    for (let i = 0; i < 5; i++) await seed(`B${i}`, 'Bug', 2);
    for (let i = 0; i < 3; i++) await seed(`S${i}`, 'Story', 3);

    const s = scope();
    const flow = await computeFlow(h.db, s);
    const ctt = await computeCycleTimeByType(h.db, s);
    expect(ctt.nTotal).toBe(flow.cycleTime.n);
    expect(ctt.nTotal).toBe(15);
  });

  it('falls back to all projects when scope.jiraProjects is omitted', async () => {
    // Two projects, each with issues — with no filter, both should count.
    await h.db.insert(jiraProjects).values({ id: 'P2', key: 'P2', name: 'P2', rawJson: '{}' });
    await seed('B1', 'Bug', 1);
    await seed('B2', 'Bug', 2);
    // Seed a P2 issue directly (not via helper — helper hardcodes P1).
    await h.db.insert(jiraIssues).values({
      id: 'X1',
      key: 'P2-X1',
      projectId: 'P2',
      issuetype: 'Bug',
      statusCategoryKey: 'done',
      created: '2026-04-01T00:00:00.000Z',
      updated: '2026-04-04T00:00:00.000Z',
      resolutiondate: '2026-04-04T00:00:00.000Z',
      rawJson: '{}',
    });

    const r = await computeCycleTimeByType(h.db, scope({ jiraProjects: undefined }));
    expect(r.nTotal).toBe(3);
    expect(r.perType.find((p) => p.type === 'Bug')?.n).toBe(3);
  });
});
