import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Config } from '../config/schema.js';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { jiraIssueChangelog, jiraIssues, jiraProjects } from '../db/schema.js';
import { computeFlow } from './flow.js';
import type { MetricScope } from './scope.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-flow-'));
  await runMigrations(join(dir, 't.db'));
  h = await openDatabase(join(dir, 't.db'));
  await h.db.insert(jiraProjects).values({ id: 'P1', key: 'P1', name: 'P1', rawJson: '{}' });
});
afterEach(() => h.close());

const scope = (overrides: Partial<MetricScope> = {}): MetricScope => ({
  from: '2026-04-01T00:00:00.000Z',
  to: '2026-05-01T00:00:00.000Z',
  jiraProjects: ['P1'],
  ...overrides,
});

// Minimal config builder — tests pass specific columnRoles in.
const cfg = (columnRoles: Config['flow']['columnRoles'] = []): Config => ({
  teams: [],
  deploy: [],
  filters: { excludeBots: true },
  flow: { columnRoles },
});

async function seedDictionary(
  statusName: string,
  statusCategoryKey: 'new' | 'indeterminate' | 'done',
): Promise<void> {
  // Insert a reference issue so categoryByName can learn this status name.
  await h.db.insert(jiraIssues).values({
    id: `dict-${statusName}`,
    key: `P1-D-${statusName}`,
    projectId: 'P1',
    statusName,
    statusCategoryKey,
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    resolutiondate: null,
    rawJson: '{}',
  });
}

async function seedResolvedIssue(
  id: string,
  args: {
    created: string;
    resolutiondate: string;
    currentStatus: string;
    currentCategory: 'new' | 'indeterminate' | 'done';
  },
): Promise<void> {
  await h.db.insert(jiraIssues).values({
    id,
    key: `P1-${id}`,
    projectId: 'P1',
    issuetype: 'Task',
    statusName: args.currentStatus,
    statusCategoryKey: args.currentCategory,
    created: args.created,
    updated: args.resolutiondate,
    resolutiondate: args.resolutiondate,
    rawJson: '{}',
  });
}

// Stable id generator so the walker's no-op check (compares toId) works.
const STATUS_IDS = new Map<string, string>();
function sidFor(name: string): string {
  const cached = STATUS_IDS.get(name);
  if (cached) return cached;
  const id = String(STATUS_IDS.size + 1);
  STATUS_IDS.set(name, id);
  return id;
}

async function seedTransition(
  issueId: string,
  tag: string,
  created: string,
  fromName: string,
  toName: string,
): Promise<void> {
  await h.db.insert(jiraIssueChangelog).values({
    id: `${issueId}-${tag}`,
    issueId,
    created,
    itemsJson: JSON.stringify([
      {
        field: 'status',
        from: sidFor(fromName),
        fromString: fromName,
        to: sidFor(toName),
        toString: toName,
      },
    ]),
    rawJson: '{}',
  });
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe('computeFlow.flowEfficiency', () => {
  it('all-active issue yields value = 1.0 and empty gate breakdown sums', async () => {
    await seedDictionary('In Progress', 'indeterminate');
    await seedDictionary('Done', 'done');
    await seedResolvedIssue('I1', {
      created: '2026-04-01T00:00:00.000Z',
      resolutiondate: '2026-04-03T00:00:00.000Z',
      currentStatus: 'Done',
      currentCategory: 'done',
    });
    await seedTransition('I1', 'T1', '2026-04-01T00:00:00.000Z', 'To Do', 'In Progress');
    await seedTransition('I1', 'T2', '2026-04-03T00:00:00.000Z', 'In Progress', 'Done');

    const r = await computeFlow(
      h.db,
      scope(),
      cfg([{ match: { name: 'In Progress' }, role: 'active-work' }]),
    );
    expect(r.flowEfficiency.value).toBe(1);
    expect(r.flowEfficiency.activeSeconds).toBeGreaterThan(0);
    expect(r.flowEfficiency.gateSeconds).toBe(0);
    expect(r.flowEfficiency.gateBreakdown.every((b) => b.seconds === 0 && b.ratio === 0)).toBe(
      true,
    );
    expect(r.flowEfficiency.unclassifiedStatuses).toEqual([]);
    expect(r.flowEfficiency.valueExcludingExternalBlocker).toBe(1);
  });

  it('all-gate issue yields value = 0.0 with full breakdown to one kind', async () => {
    await seedDictionary('Code Review', 'indeterminate');
    await seedDictionary('Done', 'done');
    await seedResolvedIssue('I1', {
      created: '2026-04-01T00:00:00.000Z',
      resolutiondate: '2026-04-03T00:00:00.000Z',
      currentStatus: 'Done',
      currentCategory: 'done',
    });
    await seedTransition('I1', 'T1', '2026-04-01T00:00:00.000Z', 'To Do', 'Code Review');
    await seedTransition('I1', 'T2', '2026-04-03T00:00:00.000Z', 'Code Review', 'Done');

    const r = await computeFlow(
      h.db,
      scope(),
      cfg([{ match: { name: 'Code Review' }, role: 'gate', gateKind: 'code-review' }]),
    );
    expect(r.flowEfficiency.value).toBe(0);
    expect(r.flowEfficiency.gateSeconds).toBeGreaterThan(0);
    const cr = r.flowEfficiency.gateBreakdown.find((b) => b.kind === 'code-review');
    expect(cr?.ratio).toBe(1);
    for (const b of r.flowEfficiency.gateBreakdown) {
      if (b.kind !== 'code-review') expect(b.ratio).toBe(0);
    }
  });

  it('mixed 3d active / 2d code-review / 1d QA — value=0.5, breakdown correct', async () => {
    await seedDictionary('In Progress', 'indeterminate');
    await seedDictionary('Code Review', 'indeterminate');
    await seedDictionary('QA STAGING', 'indeterminate');
    await seedDictionary('Done', 'done');
    await seedResolvedIssue('I1', {
      created: '2026-04-01T00:00:00.000Z',
      resolutiondate: '2026-04-07T00:00:00.000Z',
      currentStatus: 'Done',
      currentCategory: 'done',
    });
    // 3 days active (Apr 1 → Apr 4)
    await seedTransition('I1', 'T1', '2026-04-01T00:00:00.000Z', 'To Do', 'In Progress');
    await seedTransition('I1', 'T2', '2026-04-04T00:00:00.000Z', 'In Progress', 'Code Review');
    // 2 days code-review (Apr 4 → Apr 6)
    await seedTransition('I1', 'T3', '2026-04-06T00:00:00.000Z', 'Code Review', 'QA STAGING');
    // 1 day QA (Apr 6 → Apr 7)
    await seedTransition('I1', 'T4', '2026-04-07T00:00:00.000Z', 'QA STAGING', 'Done');

    const r = await computeFlow(
      h.db,
      scope(),
      cfg([
        { match: { name: 'In Progress' }, role: 'active-work' },
        { match: { name: 'Code Review' }, role: 'gate', gateKind: 'code-review' },
        { match: { name: 'QA STAGING' }, role: 'gate', gateKind: 'qa' },
      ]),
    );
    expect(r.flowEfficiency.value).toBeCloseTo(0.5, 3); // 3 / (3+3)
    const cr = r.flowEfficiency.gateBreakdown.find((b) => b.kind === 'code-review');
    const qa = r.flowEfficiency.gateBreakdown.find((b) => b.kind === 'qa');
    expect(cr?.ratio).toBeCloseTo(2 / 3, 3);
    expect(qa?.ratio).toBeCloseTo(1 / 3, 3);
  });

  it('external-blocker isolation: value differs from valueExcludingExternalBlocker', async () => {
    await seedDictionary('In Progress', 'indeterminate');
    await seedDictionary('ON-HOLD', 'new');
    await seedDictionary('Done', 'done');
    await seedResolvedIssue('I1', {
      created: '2026-04-01T00:00:00.000Z',
      resolutiondate: '2026-04-03T00:00:00.000Z',
      currentStatus: 'Done',
      currentCategory: 'done',
    });
    // 1 day active
    await seedTransition('I1', 'T1', '2026-04-01T00:00:00.000Z', 'To Do', 'In Progress');
    // 1 day external-blocker
    await seedTransition('I1', 'T2', '2026-04-02T00:00:00.000Z', 'In Progress', 'ON-HOLD');
    await seedTransition('I1', 'T3', '2026-04-03T00:00:00.000Z', 'ON-HOLD', 'Done');

    const r = await computeFlow(
      h.db,
      scope(),
      cfg([
        { match: { name: 'In Progress' }, role: 'active-work' },
        { match: { name: 'ON-HOLD' }, role: 'gate', gateKind: 'external-blocker' },
      ]),
    );
    expect(r.flowEfficiency.value).toBeCloseTo(0.5, 3);
    expect(r.flowEfficiency.valueExcludingExternalBlocker).toBe(1);
  });

  it('backlog time is excluded from the ratio', async () => {
    await seedDictionary('To Do', 'new');
    await seedDictionary('In Progress', 'indeterminate');
    await seedDictionary('Done', 'done');
    await seedResolvedIssue('I1', {
      created: '2026-04-01T00:00:00.000Z',
      resolutiondate: '2026-04-03T00:00:00.000Z',
      currentStatus: 'Done',
      currentCategory: 'done',
    });
    // 1 day in To Do → then 1 day active
    await seedTransition('I1', 'T1', '2026-04-02T00:00:00.000Z', 'To Do', 'In Progress');
    await seedTransition('I1', 'T2', '2026-04-03T00:00:00.000Z', 'In Progress', 'Done');

    const r = await computeFlow(
      h.db,
      scope(),
      cfg([{ match: { name: 'In Progress' }, role: 'active-work' }]),
    );
    expect(r.flowEfficiency.value).toBe(1); // only active-time counted
    // Active ~ 86400 seconds
    expect(r.flowEfficiency.activeSeconds).toBeCloseTo(86400, -2);
  });

  it('no-config fallback: empty columnRoles returns value via statusCategory with a reason hint', async () => {
    await seedDictionary('In Progress', 'indeterminate');
    await seedDictionary('Done', 'done');
    await seedResolvedIssue('I1', {
      created: '2026-04-01T00:00:00.000Z',
      resolutiondate: '2026-04-03T00:00:00.000Z',
      currentStatus: 'Done',
      currentCategory: 'done',
    });
    await seedTransition('I1', 'T1', '2026-04-01T00:00:00.000Z', 'To Do', 'In Progress');
    await seedTransition('I1', 'T2', '2026-04-03T00:00:00.000Z', 'In Progress', 'Done');

    const r = await computeFlow(h.db, scope(), cfg([]));
    expect(r.flowEfficiency.value).toBe(1);
    expect(r.flowEfficiency.reason).toMatch(/statusCategory/);
    expect(r.flowEfficiency.reason).toMatch(/configure/);
  });

  it('unclassified statuses surface in output', async () => {
    // 'Mystery' status has no statusCategoryKey mapping and no rule
    await seedResolvedIssue('I1', {
      created: '2026-04-01T00:00:00.000Z',
      resolutiondate: '2026-04-03T00:00:00.000Z',
      currentStatus: 'Done',
      currentCategory: 'done',
    });
    await seedTransition('I1', 'T1', '2026-04-01T00:00:00.000Z', 'To Do', 'Mystery');
    await seedTransition('I1', 'T2', '2026-04-03T00:00:00.000Z', 'Mystery', 'Done');
    // No dictionary entry for 'Mystery' — category lookup returns undefined → null fallback

    const r = await computeFlow(
      h.db,
      scope(),
      cfg([{ match: { name: 'Code Review' }, role: 'gate', gateKind: 'code-review' }]),
    );
    expect(r.flowEfficiency.unclassifiedStatuses.length).toBeGreaterThan(0);
    expect(r.flowEfficiency.unclassifiedStatuses[0]?.statusName).toBe('Mystery');
    expect(r.flowEfficiency.reason).toMatch(/unclassified/);
  });

  it('gateBreakdown sums to gateSeconds', async () => {
    await seedDictionary('In Progress', 'indeterminate');
    await seedDictionary('Code Review', 'indeterminate');
    await seedDictionary('QA STAGING', 'indeterminate');
    await seedDictionary('Done', 'done');
    await seedResolvedIssue('I1', {
      created: '2026-04-01T00:00:00.000Z',
      resolutiondate: '2026-04-07T00:00:00.000Z',
      currentStatus: 'Done',
      currentCategory: 'done',
    });
    await seedTransition('I1', 'T1', '2026-04-01T00:00:00.000Z', 'To Do', 'In Progress');
    await seedTransition('I1', 'T2', '2026-04-03T00:00:00.000Z', 'In Progress', 'Code Review');
    await seedTransition('I1', 'T3', '2026-04-05T00:00:00.000Z', 'Code Review', 'QA STAGING');
    await seedTransition('I1', 'T4', '2026-04-07T00:00:00.000Z', 'QA STAGING', 'Done');

    const r = await computeFlow(
      h.db,
      scope(),
      cfg([
        { match: { name: 'In Progress' }, role: 'active-work' },
        { match: { name: 'Code Review' }, role: 'gate', gateKind: 'code-review' },
        { match: { name: 'QA STAGING' }, role: 'gate', gateKind: 'qa' },
      ]),
    );
    const sum = r.flowEfficiency.gateBreakdown.reduce((s, b) => s + b.seconds, 0);
    expect(sum).toBe(r.flowEfficiency.gateSeconds);
  });

  it('re-running with identical inputs yields deep-equal output (determinism)', async () => {
    await seedDictionary('In Progress', 'indeterminate');
    await seedDictionary('Code Review', 'indeterminate');
    await seedDictionary('Done', 'done');
    await seedResolvedIssue('I1', {
      created: '2026-04-01T00:00:00.000Z',
      resolutiondate: '2026-04-05T00:00:00.000Z',
      currentStatus: 'Done',
      currentCategory: 'done',
    });
    await seedTransition('I1', 'T1', '2026-04-01T00:00:00.000Z', 'To Do', 'In Progress');
    await seedTransition('I1', 'T2', '2026-04-03T00:00:00.000Z', 'In Progress', 'Code Review');
    await seedTransition('I1', 'T3', '2026-04-05T00:00:00.000Z', 'Code Review', 'Done');

    const conf = cfg([
      { match: { name: 'In Progress' }, role: 'active-work' },
      { match: { name: 'Code Review' }, role: 'gate', gateKind: 'code-review' },
    ]);
    const a = await computeFlow(h.db, scope(), conf);
    const b = await computeFlow(h.db, scope(), conf);
    expect(a.flowEfficiency).toEqual(b.flowEfficiency);
  });

  it('existing fields (value, prereqOk, reason) still present even when prereq fails', async () => {
    // No issues resolved in window.
    const r = await computeFlow(h.db, scope(), cfg([]));
    expect(r.flowEfficiency).toHaveProperty('value');
    expect(r.flowEfficiency).toHaveProperty('prereqOk');
    expect(r.flowEfficiency).toHaveProperty('reason');
    expect(r.flowEfficiency.value).toBeNull();
    expect(r.flowEfficiency.prereqOk).toBe(false);
  });

  it('all five gateKind entries appear in gateBreakdown even when unused', async () => {
    await seedDictionary('In Progress', 'indeterminate');
    await seedDictionary('Done', 'done');
    await seedResolvedIssue('I1', {
      created: '2026-04-01T00:00:00.000Z',
      resolutiondate: '2026-04-03T00:00:00.000Z',
      currentStatus: 'Done',
      currentCategory: 'done',
    });
    await seedTransition('I1', 'T1', '2026-04-01T00:00:00.000Z', 'To Do', 'In Progress');
    await seedTransition('I1', 'T2', '2026-04-03T00:00:00.000Z', 'In Progress', 'Done');

    const r = await computeFlow(
      h.db,
      scope(),
      cfg([{ match: { name: 'In Progress' }, role: 'active-work' }]),
    );
    expect(r.flowEfficiency.gateBreakdown.map((b) => b.kind)).toEqual([
      'code-review',
      'qa',
      'deploy',
      'external-blocker',
      'other',
    ]);
  });
});
