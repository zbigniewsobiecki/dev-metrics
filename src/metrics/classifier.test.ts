import { describe, expect, it } from 'vitest';
import type { ColumnRoleEntry } from '../config/schema.js';
import { classifyStatus } from './classifier.js';

const entry = (e: ColumnRoleEntry) => e;

describe('classifyStatus', () => {
  it('returns first-match-wins ordering', () => {
    const rules = [
      entry({ match: { name: 'Code Review' }, role: 'gate', gateKind: 'code-review' }),
      entry({ match: { namePattern: '(?i)code review' }, role: 'active-work' }),
    ];
    const r = classifyStatus({
      statusName: 'Code Review',
      statusCategoryKey: 'indeterminate',
      rules,
    });
    expect(r.role).toBe('gate');
    expect(r.gateKind).toBe('code-review');
    expect(r.ruleIndex).toBe(0);
  });

  it('exact name match matches before a later regex that would also match', () => {
    const rules = [
      entry({ match: { name: 'QA STAGING' }, role: 'gate', gateKind: 'qa' }),
      entry({ match: { namePattern: '(?i)qa' }, role: 'gate', gateKind: 'other' }),
    ];
    const r = classifyStatus({
      statusName: 'QA STAGING',
      statusCategoryKey: 'indeterminate',
      rules,
    });
    expect(r.ruleIndex).toBe(0);
    expect(r.gateKind).toBe('qa');
  });

  it('regex match fires when exact-name rule does not apply', () => {
    const rules = [
      entry({ match: { name: 'Code Review' }, role: 'gate', gateKind: 'code-review' }),
      entry({ match: { namePattern: '(?i)qa' }, role: 'gate', gateKind: 'qa' }),
    ];
    const r = classifyStatus({
      statusName: 'QA PREPROD',
      statusCategoryKey: 'indeterminate',
      rules,
    });
    expect(r.ruleIndex).toBe(1);
    expect(r.gateKind).toBe('qa');
  });

  it('board-scoped match applies only when board id matches', () => {
    const rules = [entry({ match: { board: 'Platform', name: 'Icebox' }, role: 'backlog' })];
    const miss = classifyStatus({
      statusName: 'Icebox',
      statusCategoryKey: null,
      boardName: 'Mobile',
      rules,
    });
    expect(miss.ruleIndex).toBeNull();

    const hit = classifyStatus({
      statusName: 'Icebox',
      statusCategoryKey: null,
      boardName: 'Platform',
      rules,
    });
    expect(hit.ruleIndex).toBe(0);
    expect(hit.role).toBe('backlog');
  });

  it('gate rule without gateKind yields a gate role with no gateKind', () => {
    const rules = [entry({ match: { name: 'Awaiting release' }, role: 'gate' })];
    const r = classifyStatus({
      statusName: 'Awaiting release',
      statusCategoryKey: 'indeterminate',
      rules,
    });
    expect(r.role).toBe('gate');
    expect(r.gateKind).toBeUndefined();
  });

  it('falls back to statusCategory=done → terminal', () => {
    const r = classifyStatus({
      statusName: 'Closed',
      statusCategoryKey: 'done',
      rules: [],
    });
    expect(r.role).toBe('terminal');
    expect(r.ruleIndex).toBeNull();
  });

  it('falls back to statusCategory=new → backlog', () => {
    const r = classifyStatus({
      statusName: 'Backlog',
      statusCategoryKey: 'new',
      rules: [],
    });
    expect(r.role).toBe('backlog');
  });

  it('falls back to statusCategory=indeterminate → active-work', () => {
    const r = classifyStatus({
      statusName: 'Doing',
      statusCategoryKey: 'indeterminate',
      rules: [],
    });
    expect(r.role).toBe('active-work');
  });

  it('returns role=unknown when both rules miss and statusCategoryKey is null', () => {
    const r = classifyStatus({
      statusName: 'Mystery',
      statusCategoryKey: null,
      rules: [],
    });
    expect(r.role).toBe('unknown');
  });

  it('case-insensitive regex rule matches upper or lower case input', () => {
    const rules = [
      entry({ match: { namePattern: '(?i)code review' }, role: 'gate', gateKind: 'code-review' }),
    ];
    for (const name of ['code review', 'Code Review', 'CODE REVIEW']) {
      const r = classifyStatus({ statusName: name, statusCategoryKey: 'indeterminate', rules });
      expect(r.role).toBe('gate');
    }
  });

  it('rule with only `name` (exact) does not fire on a different string', () => {
    const rules = [
      entry({ match: { name: 'Code Review' }, role: 'gate', gateKind: 'code-review' }),
    ];
    const r = classifyStatus({
      statusName: 'code review',
      statusCategoryKey: 'indeterminate',
      rules,
    });
    expect(r.ruleIndex).toBeNull();
    expect(r.role).toBe('active-work'); // fell through to statusCategory
  });

  it('null statusName yields unknown when no rule matches', () => {
    const r = classifyStatus({ statusName: null, statusCategoryKey: null, rules: [] });
    expect(r.role).toBe('unknown');
  });
});
