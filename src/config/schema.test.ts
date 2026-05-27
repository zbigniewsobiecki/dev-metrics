import { describe, expect, it } from 'vitest';
import { ColumnRoleEntrySchema, GateKindSchema, JiraConfigSchema } from './schema.js';

describe('JiraConfigSchema.devStatusLinking', () => {
  it('defaults to false when omitted', () => {
    const parsed = JiraConfigSchema.parse({
      baseUrl: 'https://x.atlassian.net',
      projects: ['ACME'],
    });
    expect(parsed.devStatusLinking).toBe(false);
  });

  it('accepts explicit true', () => {
    const parsed = JiraConfigSchema.parse({
      baseUrl: 'https://x.atlassian.net',
      projects: ['ACME'],
      devStatusLinking: true,
    });
    expect(parsed.devStatusLinking).toBe(true);
  });

  it('rejects non-boolean', () => {
    expect(() =>
      JiraConfigSchema.parse({
        baseUrl: 'https://x.atlassian.net',
        projects: ['ACME'],
        devStatusLinking: 'yes',
      }),
    ).toThrow();
  });
});

describe('ColumnRoleEntrySchema.gateKind', () => {
  const baseMatch = { name: 'Code Review' };

  it('accepts a gate entry with gateKind: code-review', () => {
    const parsed = ColumnRoleEntrySchema.parse({
      match: baseMatch,
      role: 'gate',
      gateKind: 'code-review',
    });
    expect(parsed.role).toBe('gate');
    expect(parsed.gateKind).toBe('code-review');
  });

  it('accepts a gate entry without gateKind (backward compat) — no field on the output', () => {
    const parsed = ColumnRoleEntrySchema.parse({
      match: baseMatch,
      role: 'gate',
    });
    expect(parsed.role).toBe('gate');
    expect(parsed.gateKind).toBeUndefined();
  });

  it.each(
    GateKindSchema.options.map((v) => [v]),
  )('accepts a gate entry with gateKind: %s', (kind) => {
    const parsed = ColumnRoleEntrySchema.parse({
      match: baseMatch,
      role: 'gate',
      gateKind: kind,
    });
    expect(parsed.gateKind).toBe(kind);
  });

  it('rejects gateKind on an active-work entry', () => {
    expect(() =>
      ColumnRoleEntrySchema.parse({
        match: baseMatch,
        role: 'active-work',
        gateKind: 'qa',
      }),
    ).toThrow(/gateKind.*gate/i);
  });

  it('rejects gateKind on a terminal entry', () => {
    expect(() =>
      ColumnRoleEntrySchema.parse({
        match: baseMatch,
        role: 'terminal',
        gateKind: 'other',
      }),
    ).toThrow(/gateKind.*gate/i);
  });

  it('rejects gateKind on a backlog entry', () => {
    expect(() =>
      ColumnRoleEntrySchema.parse({
        match: baseMatch,
        role: 'backlog',
        gateKind: 'qa',
      }),
    ).toThrow(/gateKind.*gate/i);
  });

  it('rejects an unknown gateKind value', () => {
    expect(() =>
      ColumnRoleEntrySchema.parse({
        match: baseMatch,
        role: 'gate',
        gateKind: 'security-review',
      }),
    ).toThrow();
  });

  it('still accepts entries without any gateKind at all (no regression)', () => {
    // All four existing roles must still parse without gateKind.
    for (const role of ['active-work', 'gate', 'backlog', 'terminal'] as const) {
      const parsed = ColumnRoleEntrySchema.parse({ match: baseMatch, role });
      expect(parsed.role).toBe(role);
    }
  });
});
