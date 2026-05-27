import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type DatabaseHandle, openDatabase } from '../../../src/db/client.js';
import { runMigrations } from '../../../src/db/migrate.js';
import {
  ghPullRequests,
  ghRepositories,
  ghReviewComments,
  ghReviews,
  jiraIssues,
  jiraProjects,
  syncWatermarks,
  users,
} from '../../../src/db/schema.js';

export type SeedRepoInput = { id?: number; fullName: string; defaultBranch?: string };
export type SeedUserInput = {
  id: number;
  login: string;
  email?: string | null;
  type?: string;
};
export type SeedPrInput = {
  id: number;
  repoId: number;
  number: number;
  updatedAt: string;
  createdAt?: string;
  mergedAt?: string | null;
  merged?: boolean;
  state?: string;
  title?: string;
  userId?: number | null;
  headSha?: string;
};
export type SeedReviewInput = {
  id: number;
  prId: number;
  userId?: number | null;
  state?: string;
  submittedAt?: string;
};
export type SeedReviewCommentInput = {
  id: number;
  prId: number;
  reviewId?: number | null;
  body?: string;
  createdAt?: string;
  updatedAt?: string;
};
export type SeedJiraProjectInput = { id: string; key: string; name?: string };
export type SeedJiraIssueInput = {
  id: string;
  key: string;
  projectId: string;
  updated?: string;
  created?: string;
  statusCategoryKey?: string;
  reporterAccountId?: string | null;
  assigneeAccountId?: string | null;
};
export type SeedWatermarkInput = {
  resourceKind: string;
  scopeKey: string;
  lastUpdatedAt: string | null;
};

export interface SeedDb extends DatabaseHandle {
  seedRepo(input: SeedRepoInput): Promise<{ repoId: number }>;
  seedUser(input: SeedUserInput): Promise<void>;
  seedPr(input: SeedPrInput): Promise<void>;
  seedReview(input: SeedReviewInput): Promise<void>;
  seedReviewComment(input: SeedReviewCommentInput): Promise<void>;
  seedJiraProject(input: SeedJiraProjectInput): Promise<void>;
  seedJiraIssue(input: SeedJiraIssueInput): Promise<void>;
  seedWatermark(input: SeedWatermarkInput): Promise<void>;
}

/**
 * Open a fresh in-memory-style SQLite (actually a temp file because better-sqlite3
 * needs a path), run all migrations, and return a handle with row-builder helpers.
 */
export async function seedDb(): Promise<SeedDb> {
  const dir = await mkdtemp(join(tmpdir(), 'dm-int-'));
  const path = join(dir, 't.db');
  await runMigrations(path);
  const handle = await openDatabase(path);

  const seed: SeedDb = Object.assign(handle, {
    async seedRepo({ id = 1, fullName, defaultBranch = 'main' }: SeedRepoInput) {
      await handle.db
        .insert(ghRepositories)
        .values({
          id,
          fullName,
          ownerLogin: fullName.split('/')[0] ?? 'owner',
          defaultBranch,
          rawJson: '{}',
        })
        .onConflictDoNothing();
      return { repoId: id };
    },
    async seedUser({ id, login, email = null, type = 'User' }: SeedUserInput) {
      await handle.db
        .insert(users)
        .values({ id, login, email, type, rawJson: '{}' })
        .onConflictDoNothing();
    },
    async seedPr({
      id,
      repoId,
      number,
      updatedAt,
      createdAt = updatedAt,
      mergedAt = null,
      merged = mergedAt !== null,
      state = merged ? 'closed' : 'open',
      title = `PR ${number}`,
      userId = null,
      headSha = `sha-${id}`,
    }: SeedPrInput) {
      await handle.db
        .insert(ghPullRequests)
        .values({
          id,
          repoId,
          number,
          state,
          merged,
          mergedAt,
          createdAt,
          updatedAt,
          title,
          userId,
          headSha,
          rawJson: '{}',
        })
        .onConflictDoNothing();
    },
    async seedReview({
      id,
      prId,
      userId = null,
      state = 'APPROVED',
      submittedAt = '2026-04-15T10:00:00.000Z',
    }: SeedReviewInput) {
      await handle.db
        .insert(ghReviews)
        .values({ id, prId, userId, state, submittedAt, rawJson: '{}' })
        .onConflictDoNothing();
    },
    async seedReviewComment({
      id,
      prId,
      reviewId = null,
      body = 'comment body',
      createdAt = '2026-04-15T11:00:00.000Z',
      updatedAt = '2026-04-15T11:00:00.000Z',
    }: SeedReviewCommentInput) {
      await handle.db
        .insert(ghReviewComments)
        .values({ id, prId, reviewId, body, createdAt, updatedAt, rawJson: '{}' })
        .onConflictDoNothing();
    },
    async seedJiraProject({ id, key, name = key }: SeedJiraProjectInput) {
      await handle.db
        .insert(jiraProjects)
        .values({ id, key, name, rawJson: '{}' })
        .onConflictDoNothing();
    },
    async seedJiraIssue({
      id,
      key,
      projectId,
      updated = '2026-04-15T10:00:00.000Z',
      created = '2026-04-10T10:00:00.000Z',
      statusCategoryKey = 'indeterminate',
      reporterAccountId = null,
      assigneeAccountId = null,
    }: SeedJiraIssueInput) {
      await handle.db
        .insert(jiraIssues)
        .values({
          id,
          key,
          projectId,
          created,
          updated,
          statusCategoryKey,
          reporterAccountId,
          assigneeAccountId,
          rawJson: '{}',
        })
        .onConflictDoNothing();
    },
    async seedWatermark({ resourceKind, scopeKey, lastUpdatedAt }: SeedWatermarkInput) {
      await handle.db
        .insert(syncWatermarks)
        .values({ resourceKind, scopeKey, lastUpdatedAt })
        .onConflictDoNothing();
    },
  });

  return seed;
}
