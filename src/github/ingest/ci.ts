import type { Db } from '../../db/client.js';
import {
  ghCheckRuns,
  ghDeploymentStatuses,
  ghDeployments,
  ghStatuses,
  ghWorkflowRuns,
} from '../../db/schema.js';
import { createChildLogger } from '../../util/logger.js';
import { type ProgressSink, withProgress } from '../../util/progress.js';
import { effectiveFrom, type TimeWindow, withinWindow } from '../../util/window.js';
import type { GitHubOctokit } from '../client.js';
import { bumpWatermark, readWatermark } from '../watermark.js';
import { upsertUser } from './users.js';

const log = createChildLogger({ component: 'gh-ingest-ci' });

interface CiOptions {
  owner: string;
  repo: string;
  repoId: number;
  window: TimeWindow;
  progress?: ProgressSink;
}

// Sha-loops only need the repo identity — no time window.
type ShaOptions = Omit<CiOptions, 'window'> & { sha: string };

export async function ingestWorkflowRuns(
  client: GitHubOctokit,
  db: Db,
  opts: CiOptions,
): Promise<number> {
  const scope = `${opts.owner}/${opts.repo}`;
  const wmark = await readWatermark(db, 'gh_workflow_runs', scope);
  const since = effectiveFrom(opts.window, wmark);
  let count = 0;
  let pageNum = 0;
  let latestCreatedAt: string | null = null;
  const progressId = `gh-workflow-runs:${scope}`;

  // GitHub `created` accepts: `>=YYYY-MM-DD`, `<=YYYY-MM-DD`, or closed range `YYYY-MM-DD..YYYY-MM-DD`.
  const createdFilter = (() => {
    if (since && opts.window.to) return `${since.slice(0, 10)}..${opts.window.to.slice(0, 10)}`;
    if (since) return `>=${since}`;
    if (opts.window.to) return `<=${opts.window.to}`;
    return undefined;
  })();

  await withProgress(opts.progress, progressId, 0, `Workflow runs ${scope}`, async (tick, note) => {
    try {
      const it = client.paginate.iterator(client.rest.actions.listWorkflowRunsForRepo, {
        owner: opts.owner,
        repo: opts.repo,
        per_page: 100,
        ...(createdFilter ? { created: createdFilter } : {}),
      });
      for await (const page of it) {
        pageNum += 1;
        note(`page ${pageNum} (${page.data.length} runs)`);
        for (const run of page.data) {
          // Belt-and-braces: respect window.to client-side too.
          if (!withinWindow(run.created_at, opts.window)) continue;
          const triggeringId = await upsertUser(db, run.triggering_actor);
          await db
            .insert(ghWorkflowRuns)
            .values({
              id: run.id,
              repoId: opts.repoId,
              workflowId: run.workflow_id,
              name: run.name ?? null,
              headBranch: run.head_branch ?? null,
              headSha: run.head_sha,
              event: run.event,
              status: run.status ?? null,
              conclusion: run.conclusion ?? null,
              runNumber: run.run_number,
              runAttempt: run.run_attempt ?? null,
              runStartedAt: run.run_started_at ?? null,
              createdAt: run.created_at,
              updatedAt: run.updated_at,
              triggeringActorId: triggeringId,
              rawJson: JSON.stringify(run),
            })
            .onConflictDoUpdate({
              target: ghWorkflowRuns.id,
              set: {
                status: run.status ?? null,
                conclusion: run.conclusion ?? null,
                updatedAt: run.updated_at,
                rawJson: JSON.stringify(run),
              },
            });
          count += 1;
          tick();
          if (!latestCreatedAt || run.created_at > latestCreatedAt)
            latestCreatedAt = run.created_at;
        }
      }
    } catch (err) {
      log.debug({ err, repo: scope }, 'workflow runs endpoint failed (Actions may be disabled)');
    }
  });

  if (latestCreatedAt) await bumpWatermark(db, 'gh_workflow_runs', scope, latestCreatedAt);
  return count;
}

export async function ingestDeployments(
  client: GitHubOctokit,
  db: Db,
  opts: CiOptions,
): Promise<number> {
  let count = 0;
  const progressId = `gh-deployments:${opts.owner}/${opts.repo}`;
  // Deployments API returns newest first and has no `since` query param.
  // We resolve the lower bound from window+watermark, walk pages, and break
  // early once a deployment's created_at falls below it.
  const scope = `${opts.owner}/${opts.repo}`;
  const wmark = await readWatermark(db, 'gh_deployments', scope);
  const since = effectiveFrom(opts.window, wmark);
  let latestCreatedAt: string | null = null;
  await withProgress(
    opts.progress,
    progressId,
    0,
    `Deployments ${opts.owner}/${opts.repo}`,
    async (tick, note) => {
      try {
        const it = client.paginate.iterator(client.rest.repos.listDeployments, {
          owner: opts.owner,
          repo: opts.repo,
          per_page: 100,
        });
        outer: for await (const page of it) {
          note(`${page.data.length} deployments on this page`);
          for (const d of page.data) {
            // Lower bound: results sorted by id desc (~ created_at desc); break once we cross it.
            if (since && d.created_at <= since) break outer;
            // Upper bound: skip-but-don't-break (older deployments may follow).
            if (!withinWindow(d.created_at, opts.window)) continue;
            if (!latestCreatedAt || d.created_at > latestCreatedAt) latestCreatedAt = d.created_at;
            const creatorId = await upsertUser(db, d.creator);
            await db
              .insert(ghDeployments)
              .values({
                id: d.id,
                repoId: opts.repoId,
                sha: d.sha,
                ref: d.ref ?? null,
                environment: d.environment ?? null,
                task: d.task ?? null,
                creatorId,
                productionEnvironment: d.production_environment ?? false,
                transientEnvironment: d.transient_environment ?? false,
                createdAt: d.created_at,
                updatedAt: d.updated_at,
                rawJson: JSON.stringify(d),
              })
              .onConflictDoUpdate({
                target: ghDeployments.id,
                set: {
                  environment: d.environment ?? null,
                  updatedAt: d.updated_at,
                  rawJson: JSON.stringify(d),
                },
              });
            count += 1;
            tick();
            // Fetch statuses for this deployment
            try {
              const st = await client.paginate(client.rest.repos.listDeploymentStatuses, {
                owner: opts.owner,
                repo: opts.repo,
                deployment_id: d.id,
                per_page: 100,
              });
              for (const s of st) {
                const sCreator = await upsertUser(db, s.creator);
                await db
                  .insert(ghDeploymentStatuses)
                  .values({
                    id: s.id,
                    deploymentId: d.id,
                    state: s.state,
                    environment: s.environment ?? null,
                    environmentUrl: s.environment_url ?? null,
                    creatorId: sCreator,
                    createdAt: s.created_at,
                    updatedAt: s.updated_at,
                    rawJson: JSON.stringify(s),
                  })
                  .onConflictDoUpdate({
                    target: ghDeploymentStatuses.id,
                    set: {
                      state: s.state,
                      updatedAt: s.updated_at,
                      rawJson: JSON.stringify(s),
                    },
                  });
              }
            } catch (err) {
              log.warn({ err, deploymentId: d.id }, 'failed to fetch deployment statuses');
            }
          }
        }
      } catch (err) {
        log.warn({ err, repo: `${opts.owner}/${opts.repo}` }, 'deployments endpoint failed');
      }
    },
  );
  if (latestCreatedAt) await bumpWatermark(db, 'gh_deployments', scope, latestCreatedAt);
  return count;
}

export async function ingestCheckRunsForSha(
  client: GitHubOctokit,
  db: Db,
  opts: ShaOptions,
): Promise<number> {
  let count = 0;
  try {
    const resp = await client.paginate(client.rest.checks.listForRef, {
      owner: opts.owner,
      repo: opts.repo,
      ref: opts.sha,
      per_page: 100,
    });
    for (const cr of resp) {
      await db
        .insert(ghCheckRuns)
        .values({
          id: cr.id,
          repoId: opts.repoId,
          headSha: cr.head_sha,
          status: cr.status,
          conclusion: cr.conclusion ?? null,
          name: cr.name,
          startedAt: cr.started_at ?? null,
          completedAt: cr.completed_at ?? null,
          checkSuiteId: cr.check_suite?.id ?? null,
          appSlug: cr.app?.slug ?? null,
          rawJson: JSON.stringify(cr),
        })
        .onConflictDoUpdate({
          target: ghCheckRuns.id,
          set: {
            status: cr.status,
            conclusion: cr.conclusion ?? null,
            completedAt: cr.completed_at ?? null,
            rawJson: JSON.stringify(cr),
          },
        });
      count += 1;
    }
  } catch (err) {
    log.debug({ err, sha: opts.sha }, 'no check-runs for sha');
  }
  return count;
}

export async function ingestStatusesForSha(
  client: GitHubOctokit,
  db: Db,
  opts: ShaOptions,
): Promise<number> {
  let count = 0;
  try {
    const statuses = await client.paginate(client.rest.repos.listCommitStatusesForRef, {
      owner: opts.owner,
      repo: opts.repo,
      ref: opts.sha,
      per_page: 100,
    });
    for (const s of statuses) {
      const creator = await upsertUser(db, s.creator);
      await db
        .insert(ghStatuses)
        .values({
          id: s.id,
          repoId: opts.repoId,
          sha: opts.sha,
          state: s.state,
          context: s.context ?? null,
          description: s.description ?? null,
          targetUrl: s.target_url ?? null,
          creatorId: creator,
          createdAt: s.created_at ?? null,
          updatedAt: s.updated_at ?? null,
          rawJson: JSON.stringify(s),
        })
        .onConflictDoUpdate({
          target: ghStatuses.id,
          set: {
            state: s.state,
            updatedAt: s.updated_at ?? null,
            rawJson: JSON.stringify(s),
          },
        });
      count += 1;
    }
  } catch (err) {
    log.debug({ err, sha: opts.sha }, 'no statuses for sha');
  }
  return count;
}
