import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../../../config/schema.js';
import { openDatabase } from '../../../db/client.js';
import { runMigrations } from '../../../db/migrate.js';
import { ghRepositories, syncWatermarks } from '../../../db/schema.js';
import { runTrendCommand } from './trend.js';

const config: Config = {
  filters: { excludeBots: true },
  teams: [],
  deploy: [],
  flow: { columnRoles: [] },
};

let dbPath: string;
let stdoutChunks: string[];
let stderrChunks: string[];
// biome-ignore lint/suspicious/noExplicitAny: vi.spyOn generic is awkward
let stdoutSpy: any;
// biome-ignore lint/suspicious/noExplicitAny: vi.spyOn generic is awkward
let stderrSpy: any;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-trend-'));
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
  await h.db.insert(syncWatermarks).values({
    resourceKind: 'test',
    scopeKey: 'x',
    lastUpdatedAt: '2026-04-18T00:00:00.000Z',
  });
  h.close();

  stdoutChunks = [];
  stderrChunks = [];
  stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation((c) => {
    stdoutChunks.push(String(c));
    return true;
  });
  stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation((c) => {
    stderrChunks.push(String(c));
    return true;
  });
});
afterEach(() => {
  stdoutSpy.mockRestore();
  stderrSpy.mockRestore();
  process.exitCode = undefined;
});

const runOpts = (explicitFormat?: 'json' | 'table'): Parameters<typeof runTrendCommand>[2] => ({
  dbPath,
  config,
  env: { LANG: 'C', LC_ALL: 'C' } as NodeJS.ProcessEnv,
  tty: false,
  noColor: true,
  explicitFormat,
});

describe('runTrendCommand', () => {
  it('pr_cycle_pickup --percentile p85 --weeks 12 emits 12 rows', async () => {
    await runTrendCommand('pr_cycle_pickup', { percentile: 'p85', weeks: '12' }, runOpts('json'));
    const out = stdoutChunks.join('');
    const parsed = JSON.parse(out);
    expect(parsed.data.metric).toBe('pr_cycle_pickup');
    expect(parsed.data.percentile).toBe('p85');
    expect(parsed.data.weeks).toBe(12);
    expect(parsed.data.series).toHaveLength(12);
  });

  it('dora_lt --percentile p50 --weeks 8 emits 8 rows', async () => {
    await runTrendCommand('dora_lt', { percentile: 'p50', weeks: '8' }, runOpts('json'));
    const parsed = JSON.parse(stdoutChunks.join(''));
    expect(parsed.data.series).toHaveLength(8);
  });

  it('flow_throughput --weeks 4 defaults to p50 percentile', async () => {
    await runTrendCommand('flow_throughput', { weeks: '4' }, runOpts('json'));
    const parsed = JSON.parse(stdoutChunks.join(''));
    expect(parsed.data.percentile).toBe('p50');
    expect(parsed.data.series).toHaveLength(4);
  });

  it('unsupported metric → exit code 2', async () => {
    await runTrendCommand('unsupported_metric', {}, runOpts('json'));
    expect(process.exitCode).toBe(2);
    expect(stderrChunks.join('')).toMatch(/no trend dispatch/i);
  });

  it('--json shape is { data: { metric, percentile, weeks, series } }', async () => {
    await runTrendCommand('pr_cycle_pickup', { percentile: 'p85' }, runOpts('json'));
    const parsed = JSON.parse(stdoutChunks.join(''));
    expect(parsed.data).toMatchObject({
      metric: 'pr_cycle_pickup',
      percentile: 'p85',
      weeks: 12, // default
    });
    expect(Array.isArray(parsed.data.series)).toBe(true);
  });
});
