import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { bumpWatermark, readWatermark, resetWatermark, writeWatermark } from './watermark.js';

describe('watermark', () => {
  let h: DatabaseHandle;

  beforeEach(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-wm-'));
    const path = join(dir, 'test.db');
    await runMigrations(path);
    h = await openDatabase(path);
  });

  it('returns null when absent', async () => {
    expect(await readWatermark(h.db, 'pr', 'owner/repo')).toBeNull();
  });

  it('upserts on write', async () => {
    await writeWatermark(h.db, 'pr', 'owner/repo', '2026-04-17T10:00:00Z');
    expect(await readWatermark(h.db, 'pr', 'owner/repo')).toBe('2026-04-17T10:00:00Z');
    await writeWatermark(h.db, 'pr', 'owner/repo', '2026-04-18T10:00:00Z');
    expect(await readWatermark(h.db, 'pr', 'owner/repo')).toBe('2026-04-18T10:00:00Z');
  });

  it('bumpWatermark only advances forward', async () => {
    await writeWatermark(h.db, 'pr', 'a/b', '2026-04-17T00:00:00Z');
    await bumpWatermark(h.db, 'pr', 'a/b', '2026-04-16T00:00:00Z'); // older
    expect(await readWatermark(h.db, 'pr', 'a/b')).toBe('2026-04-17T00:00:00Z');
    await bumpWatermark(h.db, 'pr', 'a/b', '2026-04-18T00:00:00Z'); // newer
    expect(await readWatermark(h.db, 'pr', 'a/b')).toBe('2026-04-18T00:00:00Z');
  });

  it('resetWatermark removes the row', async () => {
    await writeWatermark(h.db, 'pr', 'a/b', '2026-04-17T00:00:00Z');
    await resetWatermark(h.db, 'pr', 'a/b');
    expect(await readWatermark(h.db, 'pr', 'a/b')).toBeNull();
  });
});
