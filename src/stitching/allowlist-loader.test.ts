import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { jiraProjects } from '../db/schema.js';
import { allowlistFromProjects, loadAllowlist } from './allowlist-loader.js';

describe('allowlistFromProjects', () => {
  it('returns uppercased set from a config-level project list', () => {
    const set = allowlistFromProjects(['ACME', 'abc', 'XyZ']);
    expect(set.size).toBe(3);
    expect(set.has('ACME')).toBe(true);
    expect(set.has('ABC')).toBe(true);
    expect(set.has('XYZ')).toBe(true);
  });

  it('returns empty set when no projects given', () => {
    const set = allowlistFromProjects([]);
    expect(set.size).toBe(0);
  });
});

describe('loadAllowlist', () => {
  let h: DatabaseHandle;

  beforeEach(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-allow-'));
    const path = join(dir, 't.db');
    await runMigrations(path);
    h = await openDatabase(path);
  });

  it('loads project keys from jira_projects', async () => {
    await h.db.insert(jiraProjects).values([
      { id: 'p1', key: 'ACME', name: 'Acme', rawJson: '{}' },
      { id: 'p2', key: 'ABC', name: 'Alpha', rawJson: '{}' },
    ]);
    const set = await loadAllowlist(h.db);
    expect(set.size).toBe(2);
    expect(set.has('ACME')).toBe(true);
    expect(set.has('ABC')).toBe(true);
  });

  it('returns empty set when no projects synced', async () => {
    const set = await loadAllowlist(h.db);
    expect(set.size).toBe(0);
  });

  it('normalizes stored keys to uppercase', async () => {
    // Shouldn't happen in practice, but be defensive.
    await h.db.insert(jiraProjects).values({
      id: 'p3',
      key: 'acme',
      name: 'lowercase',
      rawJson: '{}',
    });
    const set = await loadAllowlist(h.db);
    expect(set.has('ACME')).toBe(true);
    expect(set.has('acme')).toBe(false);
  });
});
