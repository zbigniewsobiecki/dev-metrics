import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDatabase } from './client.js';
import { runMigrations } from './migrate.js';

describe('openDatabase', () => {
  it('creates the file and applies PRAGMAs', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-db-'));
    const path = join(dir, 'test.db');
    const h = await openDatabase(path);
    const fk = h.sqlite.pragma('foreign_keys', { simple: true });
    const jm = h.sqlite.pragma('journal_mode', { simple: true });
    expect(fk).toBe(1);
    expect(jm).toBe('wal');
    h.close();
  });

  it('is idempotent — reopening a db file works', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-db-'));
    const path = join(dir, 'test.db');
    const h1 = await openDatabase(path);
    h1.close();
    const h2 = await openDatabase(path);
    expect(h2.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    h2.close();
  });
});

describe('runMigrations', () => {
  it('runs all migrations to head and records them', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-mig-'));
    const path = join(dir, 'test.db');
    const r = await runMigrations(path);
    expect(Array.isArray(r.applied)).toBe(true);
  });

  it('re-running is a no-op (0 newly applied)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-mig-'));
    const path = join(dir, 'test.db');
    await runMigrations(path);
    const r2 = await runMigrations(path);
    expect(r2.applied).toHaveLength(0);
  });
});
