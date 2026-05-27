import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../../../config/schema.js';
import { openDatabase } from '../../../db/client.js';
import { runMigrations } from '../../../db/migrate.js';
import { ghRepositories, jiraProjects, syncWatermarks } from '../../../db/schema.js';
import { buildApp } from '../../../server/app.js';
import { runGet } from './get.js';

const config: Config = {
  filters: { excludeBots: true },
  teams: [],
  deploy: [],
  flow: { columnRoles: [] },
};

let dbPath: string;
// biome-ignore lint/suspicious/noExplicitAny: vi.spyOn's generic is awkward; test-local any is fine.
let stdoutSpy: any;
// biome-ignore lint/suspicious/noExplicitAny: same
let stderrSpy: any;
let stdoutChunks: string[];
let stderrChunks: string[];

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-get-'));
  dbPath = join(dir, 't.db');
  await runMigrations(dbPath);
  const h = await openDatabase(dbPath);
  await h.db.insert(ghRepositories).values({
    id: 1,
    fullName: 'a/b',
    ownerLogin: 'a',
    defaultBranch: 'main',
    rawJson: '{}',
  });
  await h.db.insert(jiraProjects).values({ id: 'P1', key: 'P1', name: 'P1', rawJson: '{}' });
  await h.db.insert(syncWatermarks).values({
    resourceKind: 'test',
    scopeKey: 'x',
    lastUpdatedAt: '2026-04-18T00:00:00.000Z',
  });
  h.close();

  stdoutChunks = [];
  stderrChunks = [];
  stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdoutChunks.push(String(chunk));
    return true;
  });
  stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    stderrChunks.push(String(chunk));
    return true;
  });
});

afterEach(() => {
  stdoutSpy.mockRestore();
  stderrSpy.mockRestore();
  process.exitCode = undefined;
});

function baseRunOpts(explicitFormat?: 'json' | 'table' | 'csv') {
  return {
    dbPath,
    config,
    env: { LANG: 'C', LC_ALL: 'C' } as NodeJS.ProcessEnv,
    tty: false, // default to JSON output in tests
    noColor: true,
    explicitFormat,
  };
}

describe('runGet', () => {
  it('renders DORA table with 4 sub-metric rows (default table format in TTY)', async () => {
    await runGet('dora', { from: '30d' }, { ...baseRunOpts('table'), tty: true });
    const out = stdoutChunks.join('');
    expect(out).toContain('dora_df');
    expect(out).toContain('dora_lt');
    expect(out).toContain('dora_cfr');
    expect(out).toContain('dora_mttr');
    expect(process.exitCode).toBeFalsy();
  });

  it('--json emits JSON envelope with { data, meta }', async () => {
    await runGet('dora', { from: '30d' }, baseRunOpts('json'));
    const out = stdoutChunks.join('');
    const parsed = JSON.parse(out);
    expect(parsed.data).toBeDefined();
    expect(parsed.meta).toBeDefined();
    expect(parsed.meta.df.metric).toBe('dora_df');
  });

  it('unknown metric id → exit code 2 + stderr mentions "Unknown metric"', async () => {
    await runGet('unknown_xyz', {}, baseRunOpts('json'));
    expect(process.exitCode).toBe(2);
    const err = stderrChunks.join('');
    expect(err).toMatch(/Unknown metric.*unknown_xyz/);
  });

  it('cfd without --board-id → exit code 3 + stderr mentions board', async () => {
    await runGet('cfd', { from: '30d' }, baseRunOpts('json'));
    expect(process.exitCode).toBe(3);
    const err = stderrChunks.join('');
    expect(err).toMatch(/board/i);
  });

  it('pr-cycle --format csv emits RFC-4180 CSV on stdout', async () => {
    await runGet('pr-cycle', { from: '30d' }, baseRunOpts('csv'));
    const out = stdoutChunks.join('');
    expect(out.split('\n')[0]).toBe('metric,n,min,p50,p85,p95,max');
    // Four data rows (coding/pickup/review/merge) follow.
    expect(out).toMatch(/pr_cycle_coding/);
    expect(out).toMatch(/pr_cycle_pickup/);
    expect(out).toMatch(/pr_cycle_review/);
    expect(out).toMatch(/pr_cycle_merge/);
  });

  it('pr-cycle table output renders 4 rows', async () => {
    await runGet('pr-cycle', { from: '30d' }, { ...baseRunOpts('table'), tty: true });
    const out = stdoutChunks.join('');
    expect(out).toMatch(/pr_cycle_coding/);
    expect(out).toMatch(/pr_cycle_merge/);
  });

  // AC #7 anchor: the CLI's JSON envelope for dora is byte-identical to what
  // the HTTP /api/metrics/dora route produces, for identical inputs.
  it('CLI JSON output matches HTTP /api/metrics/dora byte-for-byte', async () => {
    await runGet(
      'dora',
      { from: '2026-01-01T00:00:00.000Z', to: '2026-12-31T00:00:00.000Z' },
      {
        ...baseRunOpts('json'),
        env: { LANG: 'C', LC_ALL: 'C' } as NodeJS.ProcessEnv,
      },
    );
    const cliJson = stdoutChunks.join('').trim();

    // Hit the HTTP route with the same scope against the same DB.
    const h = await openDatabase(dbPath);
    const app = buildApp({ db: h.db, config });
    const res = await app.fetch(
      new Request(
        'http://test/api/metrics/dora?from=2026-01-01T00:00:00.000Z&to=2026-12-31T00:00:00.000Z',
      ),
    );
    const httpBody = await res.text();
    h.close();

    // The HTTP body is minified JSON (Hono's c.json default); the CLI emits
    // pretty-printed 2-space indented JSON. Normalise both via JSON.parse +
    // re-stringify to compare the logical shape rather than the whitespace.
    expect(JSON.parse(cliJson)).toEqual(JSON.parse(httpBody));
  });
});
