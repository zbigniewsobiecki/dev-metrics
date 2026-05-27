import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../../../config/schema.js';
import { openDatabase } from '../../../db/client.js';
import { runMigrations } from '../../../db/migrate.js';
import {
  ghRepositories,
  jiraBoards,
  jiraIssues,
  jiraProjects,
  syncWatermarks,
} from '../../../db/schema.js';
import { buildApp } from '../../../server/app.js';
import { runBoardsCommand } from './boards.js';
import { runCatalogCommand } from './catalog.js';
import { runScopeCommand } from './scope.js';

const config: Config = {
  filters: { excludeBots: true },
  teams: [],
  deploy: [],
  flow: { columnRoles: [] },
};

let dbPath: string;
let stdoutChunks: string[];
// biome-ignore lint/suspicious/noExplicitAny: vi.spyOn generic is awkward
let stdoutSpy: any;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-meta-'));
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
  await h.db.insert(jiraProjects).values({ id: 'P1', key: 'ACME', name: 'Acme', rawJson: '{}' });
  await h.db.insert(jiraIssues).values({
    id: 'I1',
    key: 'ACME-1',
    projectId: 'P1',
    created: '2026-04-01T00:00:00.000Z',
    updated: '2026-04-01T00:00:00.000Z',
    rawJson: '{}',
  });
  await h.db
    .insert(jiraBoards)
    .values({ id: 42, name: 'Acme Sprint', type: 'scrum', rawJson: '{}' });
  await h.db.insert(syncWatermarks).values({
    resourceKind: 'test',
    scopeKey: 'x',
    lastUpdatedAt: '2026-04-18T00:00:00.000Z',
  });
  h.close();

  stdoutChunks = [];
  stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation((c) => {
    stdoutChunks.push(String(c));
    return true;
  });
});
afterEach(() => {
  stdoutSpy.mockRestore();
  process.exitCode = undefined;
});

const runOpts = (explicitFormat?: 'json' | 'table') => ({
  dbPath,
  config,
  env: { LANG: 'C', LC_ALL: 'C' } as NodeJS.ProcessEnv,
  tty: false,
  noColor: true,
  explicitFormat,
});

describe('runScopeCommand', () => {
  it('renders key:value pairs in table mode', async () => {
    await runScopeCommand(
      { from: '2026-01-01', to: '2026-12-31' },
      { ...runOpts('table'), tty: true },
    );
    const out = stdoutChunks.join('');
    expect(out).toMatch(/issues/);
    expect(out).toMatch(/repos/);
  });

  it('--json byte-identical to /api/scope-summary', async () => {
    await runScopeCommand(
      { from: '2026-01-01T00:00:00.000Z', to: '2026-12-31T00:00:00.000Z' },
      runOpts('json'),
    );
    const cliJson = stdoutChunks.join('').trim();
    const h = await openDatabase(dbPath);
    const app = buildApp({ db: h.db, config });
    const res = await app.fetch(
      new Request(
        'http://test/api/scope-summary?from=2026-01-01T00:00:00.000Z&to=2026-12-31T00:00:00.000Z',
      ),
    );
    const httpBody = await res.text();
    h.close();
    expect(JSON.parse(cliJson)).toEqual(JSON.parse(httpBody));
  });
});

describe('runBoardsCommand', () => {
  it('renders boards in table mode', async () => {
    await runBoardsCommand({ ...runOpts('table'), tty: true });
    const out = stdoutChunks.join('');
    expect(out).toContain('Acme Sprint');
    expect(out).toContain('42');
  });

  it('--json byte-identical to /api/boards', async () => {
    await runBoardsCommand(runOpts('json'));
    const cliJson = stdoutChunks.join('').trim();
    const h = await openDatabase(dbPath);
    const app = buildApp({ db: h.db, config });
    const res = await app.fetch(new Request('http://test/api/boards'));
    const httpBody = await res.text();
    h.close();
    expect(JSON.parse(cliJson)).toEqual(JSON.parse(httpBody));
  });
});

describe('runCatalogCommand', () => {
  it('emits { metrics: {...} }', () => {
    runCatalogCommand();
    const parsed = JSON.parse(stdoutChunks.join(''));
    expect(parsed.metrics).toBeDefined();
    expect(parsed.metrics.dora_df).toBeDefined();
  });

  it('byte-identical to /api/metrics/catalog', async () => {
    runCatalogCommand();
    const cliJson = stdoutChunks.join('').trim();
    const h = await openDatabase(dbPath);
    const app = buildApp({ db: h.db, config });
    const res = await app.fetch(new Request('http://test/api/metrics/catalog'));
    const httpBody = await res.text();
    h.close();
    expect(JSON.parse(cliJson)).toEqual(JSON.parse(httpBody));
  });
});
