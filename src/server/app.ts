import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type ServerType, serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { loadConfig } from '../config/load.js';
import type { Config } from '../config/schema.js';
import { type Db, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { ghRepositories, jiraProjects, syncWatermarks, userMapping, users } from '../db/schema.js';
import { parseFilters } from '../query/filter-schema.js';
import {
  loadIssueDetail,
  loadPullRequestDetail,
  runBoards,
  runBottlenecks,
  runCatalog,
  runCfd,
  runCiPipelines,
  runCycleTimeByType,
  runDora,
  runFlow,
  runForcePush,
  runHotspots,
  runOutliers,
  runPrCycle,
  runQuality,
  runReviewHealth,
  runReviewIterations,
  runScopeSummary,
  runSprints,
  runTimeInStatus,
  runTrend,
  type TrendPercentile,
} from '../query/handlers.js';
import { createChildLogger } from '../util/logger.js';

const log = createChildLogger({ component: 'server' });

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface AppOptions {
  db: Db;
  config: Config;
  staticDir?: string;
}

export function buildApp(opts: AppOptions): Hono {
  const app = new Hono();
  app.use('*', cors({ origin: '*' }));

  app.get('/api/health', async (c) => {
    const [row] = await opts.db
      .select({ c: syncWatermarks.resourceKind })
      .from(syncWatermarks)
      .limit(1);
    return c.json({ ok: true, ready: Boolean(row) });
  });

  app.get('/api/metrics/catalog', (c) => c.json(runCatalog()));

  // Helper: adapter for metric routes that parse filters and delegate to a handler.
  const handle = <T>(
    path: string,
    fn: (db: Db, scope: ReturnType<typeof parseFilters>, cfg: Config) => Promise<T>,
  ): void => {
    app.get(path, async (c) => {
      try {
        const scope = parseFilters(c.req.query());
        const result = await fn(opts.db, scope, opts.config);
        return c.json(result);
      } catch (e) {
        log.error({ path, err: e }, 'metric route failed');
        return c.json({ error: (e as Error).message }, 500);
      }
    });
  };

  handle('/api/metrics/dora', (db, scope, cfg) => runDora(db, scope, cfg));
  handle('/api/metrics/pr-cycle', (db, scope) => runPrCycle(db, scope));
  handle('/api/metrics/flow', (db, scope, cfg) => runFlow(db, scope, cfg));
  handle('/api/metrics/review-health', (db, scope) => runReviewHealth(db, scope));
  handle('/api/metrics/quality', (db, scope) => runQuality(db, scope));
  handle('/api/metrics/outliers', (db, scope) => runOutliers(db, scope));
  handle('/api/metrics/bottlenecks', (db, scope) => runBottlenecks(db, scope));
  handle('/api/metrics/hotspots', (db, scope) => runHotspots(db, scope));
  handle('/api/metrics/pipelines', (db, scope) => runCiPipelines(db, scope));
  handle('/api/metrics/sprints', (db, scope) => runSprints(db, scope));
  handle('/api/metrics/review-iterations', (db, scope) => runReviewIterations(db, scope));
  handle('/api/metrics/force-push', (db, scope) => runForcePush(db, scope));
  handle('/api/metrics/cycle-time-by-type', (db, scope) => runCycleTimeByType(db, scope));
  handle('/api/scope-summary', (db, scope) => runScopeSummary(db, scope));

  // CFD + time-in-status: 400 when boardId missing (preserved behaviour).
  app.get('/api/metrics/cfd', async (c) => {
    try {
      const scope = parseFilters(c.req.query());
      if (!scope.boardId) {
        return c.json({ error: 'boardId query param is required' }, 400);
      }
      const result = await runCfd(opts.db, scope, scope.boardId);
      return c.json(result);
    } catch (e) {
      log.error({ path: '/api/metrics/cfd', err: e }, 'metric route failed');
      return c.json({ error: (e as Error).message }, 500);
    }
  });

  app.get('/api/metrics/time-in-status', async (c) => {
    try {
      const scope = parseFilters(c.req.query());
      if (!scope.boardId) {
        return c.json({ error: 'boardId query param is required' }, 400);
      }
      const result = await runTimeInStatus(opts.db, scope, scope.boardId, opts.config);
      return c.json(result);
    } catch (e) {
      log.error({ path: '/api/metrics/time-in-status', err: e }, 'metric route failed');
      return c.json({ error: (e as Error).message }, 500);
    }
  });

  // Trend — validates params, then delegates to runTrend.
  app.get('/api/metrics/trend', async (c) => {
    try {
      const query = c.req.query();
      const metricId = query.metric;
      if (!metricId || typeof metricId !== 'string') {
        return c.json({ error: 'metric query param is required' }, 400);
      }
      const percentile = (query.percentile as TrendPercentile | undefined) ?? undefined;
      const weeks = query.weeks ? Number(query.weeks) : undefined;
      const scope = parseFilters(query);
      const result = await runTrend(opts.db, scope, opts.config, {
        metric: metricId,
        percentile,
        weeks,
      });
      return c.json(result);
    } catch (e) {
      const msg = (e as Error).message;
      // Dispatcher errors ("metric 'X' has no trend dispatch registered" /
      // "percentile 'Y' not supported for Z") are user errors → 400.
      if (/no trend dispatch|not supported/.test(msg)) {
        return c.json({ error: msg }, 400);
      }
      log.error({ path: '/api/metrics/trend', err: e }, 'trend route failed');
      return c.json({ error: msg }, 500);
    }
  });

  app.get('/api/pulls/:id', async (c) => {
    const id = Number(c.req.param('id'));
    const detail = await loadPullRequestDetail(opts.db, id);
    if (!detail) return c.json({ error: 'not found' }, 404);
    return c.json(detail);
  });

  app.get('/api/issues/:key', async (c) => {
    const key = c.req.param('key');
    const detail = await loadIssueDetail(opts.db, key);
    if (!detail) return c.json({ error: 'not found' }, 404);
    return c.json(detail);
  });

  app.get('/api/boards', async (c) => c.json(await runBoards(opts.db)));

  // UI-plumbing endpoint — enumerates the known repos and Jira projects so the
  // FilterBar multi-select popovers can populate. Not a metric; ignores the
  // filter scope; returns the full ingested set, sorted alphabetically.
  app.get('/api/scope/options', async (c) => {
    try {
      const repoRows = await opts.db
        .selectDistinct({ fullName: ghRepositories.fullName })
        .from(ghRepositories);
      const projectRows = await opts.db
        .selectDistinct({ key: jiraProjects.key })
        .from(jiraProjects);
      const repos = repoRows.map((r) => r.fullName).sort();
      const jiraProjectKeys = projectRows.map((p) => p.key).sort();
      return c.json({ data: { repos, jiraProjects: jiraProjectKeys } });
    } catch (e) {
      log.error({ path: '/api/scope/options', err: e }, 'route failed');
      return c.json({ error: (e as Error).message }, 500);
    }
  });

  app.get('/api/user-mapping', async (c) => {
    const rows = await opts.db.select().from(userMapping);
    const ghUsers = await opts.db.select().from(users);
    return c.json({ mapping: rows, githubUsers: ghUsers });
  });

  app.patch('/api/user-mapping/:ghUserId', async (c) => {
    const ghUserId = Number(c.req.param('ghUserId'));
    const body = (await c.req.json()) as { jiraAccountId?: string; verified?: boolean };
    await opts.db
      .insert(userMapping)
      .values({
        githubUserId: ghUserId,
        jiraAccountId: body.jiraAccountId ?? null,
        verified: body.verified ?? true,
        confidence: 'manual',
      })
      .onConflictDoUpdate({
        target: userMapping.githubUserId,
        set: {
          jiraAccountId: body.jiraAccountId ?? null,
          verified: body.verified ?? true,
          confidence: 'manual',
        },
      });
    return c.json({ ok: true });
  });

  // Static UI
  const staticRoot = opts.staticDir ?? resolve(__dirname, '../../dist/web');
  if (existsSync(staticRoot)) {
    app.get('/*', async (c) => {
      const pathname = new URL(c.req.url).pathname;
      const filePath =
        pathname === '/' ? join(staticRoot, 'index.html') : join(staticRoot, pathname);
      if (existsSync(filePath) && statSync(filePath).isFile()) {
        const body = await readFile(filePath);
        const ext = filePath.split('.').pop() ?? '';
        const ct: Record<string, string> = {
          html: 'text/html',
          js: 'application/javascript',
          css: 'text/css',
          svg: 'image/svg+xml',
          json: 'application/json',
          png: 'image/png',
        };
        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': ct[ext] ?? 'application/octet-stream' },
        });
      }
      // SPA fallback
      const idx = join(staticRoot, 'index.html');
      if (existsSync(idx)) {
        const body = await readFile(idx);
        return new Response(body, { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
      return c.notFound();
    });
  } else {
    app.get('/', (c) =>
      c.text('dev-metrics UI not built yet. Run `pnpm build:web` (added by plan 5).'),
    );
  }

  return app;
}

export interface ServeAppOptions {
  dbPath: string;
  configPath: string;
  port: number;
  staticDir?: string;
}

export async function startServer(
  opts: ServeAppOptions,
): Promise<{ server: ServerType; close: () => Promise<void> }> {
  await runMigrations(opts.dbPath);
  const h = await openDatabase(opts.dbPath);
  const cfg = await loadConfig(opts.configPath);

  // Refuse to start if watermarks table is empty
  const rows = h.sqlite.prepare('SELECT COUNT(*) as c FROM sync_watermarks').get() as { c: number };
  if (rows.c === 0) {
    h.close();
    throw new Error(
      'Database has not been synced yet. Run `dev-metrics sync` before `dev-metrics serve`.',
    );
  }

  const app = buildApp({ db: h.db, config: cfg, staticDir: opts.staticDir });
  const server = serve({ fetch: app.fetch, port: opts.port });

  const close = async (): Promise<void> => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    h.close();
  };

  log.info({ port: opts.port }, 'dev-metrics server started');
  return { server, close };
}
