import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../../config/schema.js';
import { openDatabase } from '../../db/client.js';
import { runMigrations } from '../../db/migrate.js';
import { syncWatermarks } from '../../db/schema.js';
import { PrereqMissingError, runCommand, UsageError } from './run-command.js';

const config: Config = {
  filters: { excludeBots: true },
  teams: [],
  deploy: [],
  flow: { columnRoles: [] },
};

let dbPath: string;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-runcmd-'));
  dbPath = join(dir, 't.db');
  await runMigrations(dbPath);
  // Seed a watermark so the NotInitialized guard passes by default; tests that
  // target that guard override by using a fresh migrated-but-unseeded DB.
  const h = await openDatabase(dbPath);
  await h.db.insert(syncWatermarks).values({
    resourceKind: 'test',
    scopeKey: 'x',
    lastCursor: null,
    lastUpdatedAt: '2026-04-18T00:00:00.000Z',
  });
  h.close();
});

const origExitCode = process.exitCode;
afterEach(() => {
  process.exitCode = origExitCode;
});

describe('runCommand', () => {
  it('opens DB, invokes fn, closes DB', async () => {
    const fn = vi.fn(async (ctx: { db: unknown; config: Config }) => {
      expect(ctx.db).toBeDefined();
      expect(ctx.config).toBe(config);
    });
    await runCommand({ dbPath, config, env: {}, tty: false, noColor: true }, fn);
    expect(fn).toHaveBeenCalledOnce();
    expect(process.exitCode).toBeFalsy();
  });

  it('maps PrereqMissingError to exit code 3', async () => {
    await runCommand({ dbPath, config, env: {}, tty: false, noColor: true }, async () => {
      throw new PrereqMissingError('board not configured');
    });
    expect(process.exitCode).toBe(3);
  });

  it('maps UsageError to exit code 2', async () => {
    await runCommand({ dbPath, config, env: {}, tty: false, noColor: true }, async () => {
      throw new UsageError('unknown metric');
    });
    expect(process.exitCode).toBe(2);
  });

  it('maps generic Error to exit code 1', async () => {
    await runCommand({ dbPath, config, env: {}, tty: false, noColor: true }, async () => {
      throw new Error('kaboom');
    });
    expect(process.exitCode).toBe(1);
  });

  it('empty sync_watermarks triggers exit code 4 with helpful stderr hint', async () => {
    // Fresh migrated but never-seeded DB.
    const dir = await mkdtemp(join(tmpdir(), 'dm-runcmd-empty-'));
    const emptyPath = join(dir, 't.db');
    await runMigrations(emptyPath);

    const stderrLines: string[] = [];
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      stderrLines.push(String(chunk));
      return true;
    });

    await runCommand(
      { dbPath: emptyPath, config, env: {}, tty: false, noColor: true },
      async () => {
        // Won't be reached — runCommand bails before invoking fn.
      },
    );

    expect(process.exitCode).toBe(4);
    expect(stderrLines.join('')).toContain('dev-metrics sync');
    stderrSpy.mockRestore();
  });
});
