import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { users } from './shared.js';

export const ghRepositories = sqliteTable(
  'gh_repositories',
  {
    id: integer('id').primaryKey(),
    fullName: text('full_name').notNull(),
    ownerLogin: text('owner_login').notNull(),
    defaultBranch: text('default_branch').notNull().default('main'),
    private: integer('private', { mode: 'boolean' }).notNull().default(false),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    pushedAt: text('pushed_at'),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [uniqueIndex('gh_repositories_full_name_idx').on(t.fullName)],
);

export const ghPullRequests = sqliteTable(
  'gh_pull_requests',
  {
    id: integer('id').primaryKey(),
    repoId: integer('repo_id')
      .notNull()
      .references(() => ghRepositories.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    state: text('state').notNull(), // open | closed
    draft: integer('draft', { mode: 'boolean' }).notNull().default(false),
    merged: integer('merged', { mode: 'boolean' }).notNull().default(false),
    mergedAt: text('merged_at'),
    closedAt: text('closed_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    body: text('body'),
    baseRef: text('base_ref'),
    headRef: text('head_ref'),
    baseSha: text('base_sha'),
    headSha: text('head_sha'),
    mergeCommitSha: text('merge_commit_sha'),
    additions: integer('additions'),
    deletions: integer('deletions'),
    changedFiles: integer('changed_files'),
    commitsCount: integer('commits_count'),
    authorAssociation: text('author_association'),
    mergeableState: text('mergeable_state'),
    reviewDecision: text('review_decision'),
    autoMergeEnabled: integer('auto_merge_enabled', { mode: 'boolean' }).notNull().default(false),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [
    uniqueIndex('gh_pr_repo_number_idx').on(t.repoId, t.number),
    index('gh_pr_updated_at_idx').on(t.updatedAt),
    index('gh_pr_merged_at_idx').on(t.mergedAt),
  ],
);

export const ghPrLabels = sqliteTable(
  'gh_pr_labels',
  {
    prId: integer('pr_id')
      .notNull()
      .references(() => ghPullRequests.id, { onDelete: 'cascade' }),
    labelName: text('label_name').notNull(),
  },
  (t) => [primaryKey({ columns: [t.prId, t.labelName] })],
);

export const ghPrAssignees = sqliteTable(
  'gh_pr_assignees',
  {
    prId: integer('pr_id')
      .notNull()
      .references(() => ghPullRequests.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.prId, t.userId] })],
);

export const ghPrRequestedReviewers = sqliteTable(
  'gh_pr_requested_reviewers',
  {
    prId: integer('pr_id')
      .notNull()
      .references(() => ghPullRequests.id, { onDelete: 'cascade' }),
    userId: integer('user_id'),
    teamId: integer('team_id'),
    kind: text('kind').notNull(), // user | team
  },
  (t) => [index('gh_pr_req_rev_pr_idx').on(t.prId)],
);

export const ghReviews = sqliteTable(
  'gh_reviews',
  {
    id: integer('id').primaryKey(),
    prId: integer('pr_id')
      .notNull()
      .references(() => ghPullRequests.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    state: text('state').notNull(),
    submittedAt: text('submitted_at'),
    commitId: text('commit_id'),
    body: text('body'),
    authorAssociation: text('author_association'),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [
    index('gh_reviews_pr_idx').on(t.prId),
    index('gh_reviews_submitted_at_idx').on(t.submittedAt),
  ],
);

export const ghReviewComments = sqliteTable(
  'gh_review_comments',
  {
    id: integer('id').primaryKey(),
    prId: integer('pr_id')
      .notNull()
      .references(() => ghPullRequests.id, { onDelete: 'cascade' }),
    reviewId: integer('review_id').references(() => ghReviews.id, { onDelete: 'set null' }),
    inReplyToId: integer('in_reply_to_id'),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    path: text('path'),
    position: integer('position'),
    originalPosition: integer('original_position'),
    line: integer('line'),
    originalLine: integer('original_line'),
    startLine: integer('start_line'),
    side: text('side'),
    commitId: text('commit_id'),
    originalCommitId: text('original_commit_id'),
    body: text('body'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [index('gh_review_comments_pr_idx').on(t.prId)],
);

export const ghIssueComments = sqliteTable(
  'gh_issue_comments',
  {
    id: integer('id').primaryKey(),
    issueOrPrId: integer('issue_or_pr_id').notNull(),
    repoId: integer('repo_id')
      .notNull()
      .references(() => ghRepositories.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    authorAssociation: text('author_association'),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [index('gh_issue_comments_repo_idx').on(t.repoId)],
);

export const ghCommits = sqliteTable(
  'gh_commits',
  {
    sha: text('sha').primaryKey(),
    repoId: integer('repo_id')
      .notNull()
      .references(() => ghRepositories.id, { onDelete: 'cascade' }),
    authorUserId: integer('author_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    authorName: text('author_name'),
    authorEmail: text('author_email'),
    authoredAt: text('authored_at'),
    committerUserId: integer('committer_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    committerName: text('committer_name'),
    committerEmail: text('committer_email'),
    committedAt: text('committed_at'),
    message: text('message'),
    treeSha: text('tree_sha'),
    additions: integer('additions'),
    deletions: integer('deletions'),
    total: integer('total'),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [
    index('gh_commits_repo_idx').on(t.repoId),
    index('gh_commits_authored_at_idx').on(t.authoredAt),
  ],
);

export const ghCommitParents = sqliteTable(
  'gh_commit_parents',
  {
    childSha: text('child_sha')
      .notNull()
      .references(() => ghCommits.sha, { onDelete: 'cascade' }),
    parentSha: text('parent_sha').notNull(),
    ordinal: integer('ordinal').notNull(),
  },
  (t) => [primaryKey({ columns: [t.childSha, t.parentSha] })],
);

export const ghPrCommits = sqliteTable(
  'gh_pr_commits',
  {
    prId: integer('pr_id')
      .notNull()
      .references(() => ghPullRequests.id, { onDelete: 'cascade' }),
    sha: text('sha').notNull(),
    ordinal: integer('ordinal').notNull(),
  },
  (t) => [primaryKey({ columns: [t.prId, t.sha] })],
);

export const ghIssues = sqliteTable(
  'gh_issues',
  {
    id: integer('id').primaryKey(),
    repoId: integer('repo_id')
      .notNull()
      .references(() => ghRepositories.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    state: text('state').notNull(),
    stateReason: text('state_reason'),
    title: text('title').notNull(),
    body: text('body'),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    closedAt: text('closed_at'),
    closedByUserId: integer('closed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    milestoneId: integer('milestone_id'),
    isPr: integer('is_pr', { mode: 'boolean' }).notNull().default(false),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [uniqueIndex('gh_issues_repo_number_idx').on(t.repoId, t.number)],
);

export const ghTimelineEvents = sqliteTable(
  'gh_timeline_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    issueOrPrId: integer('issue_or_pr_id').notNull(),
    repoId: integer('repo_id')
      .notNull()
      .references(() => ghRepositories.id, { onDelete: 'cascade' }),
    event: text('event').notNull(),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at'),
    commitSha: text('commit_sha'),
    externalId: text('external_id'),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [
    index('gh_timeline_issue_idx').on(t.issueOrPrId),
    uniqueIndex('gh_timeline_dedupe_idx').on(t.issueOrPrId, t.event, t.externalId),
  ],
);

export const ghWorkflowRuns = sqliteTable(
  'gh_workflow_runs',
  {
    id: integer('id').primaryKey(),
    repoId: integer('repo_id')
      .notNull()
      .references(() => ghRepositories.id, { onDelete: 'cascade' }),
    workflowId: integer('workflow_id'),
    name: text('name'),
    headBranch: text('head_branch'),
    headSha: text('head_sha'),
    event: text('event'),
    status: text('status'),
    conclusion: text('conclusion'),
    runNumber: integer('run_number'),
    runAttempt: integer('run_attempt'),
    runStartedAt: text('run_started_at'),
    createdAt: text('created_at'),
    updatedAt: text('updated_at'),
    triggeringActorId: integer('triggering_actor_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [
    index('gh_workflow_runs_repo_idx').on(t.repoId),
    index('gh_workflow_runs_created_at_idx').on(t.createdAt),
  ],
);

export const ghCheckRuns = sqliteTable(
  'gh_check_runs',
  {
    id: integer('id').primaryKey(),
    repoId: integer('repo_id')
      .notNull()
      .references(() => ghRepositories.id, { onDelete: 'cascade' }),
    headSha: text('head_sha'),
    status: text('status'),
    conclusion: text('conclusion'),
    name: text('name'),
    startedAt: text('started_at'),
    completedAt: text('completed_at'),
    checkSuiteId: integer('check_suite_id'),
    appSlug: text('app_slug'),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [index('gh_check_runs_sha_idx').on(t.headSha)],
);

export const ghDeployments = sqliteTable(
  'gh_deployments',
  {
    id: integer('id').primaryKey(),
    repoId: integer('repo_id')
      .notNull()
      .references(() => ghRepositories.id, { onDelete: 'cascade' }),
    sha: text('sha').notNull(),
    ref: text('ref'),
    environment: text('environment'),
    task: text('task'),
    creatorId: integer('creator_id').references(() => users.id, { onDelete: 'set null' }),
    productionEnvironment: integer('production_environment', { mode: 'boolean' })
      .notNull()
      .default(false),
    transientEnvironment: integer('transient_environment', { mode: 'boolean' })
      .notNull()
      .default(false),
    createdAt: text('created_at'),
    updatedAt: text('updated_at'),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [index('gh_deployments_repo_idx').on(t.repoId)],
);

export const ghDeploymentStatuses = sqliteTable(
  'gh_deployment_statuses',
  {
    id: integer('id').primaryKey(),
    deploymentId: integer('deployment_id')
      .notNull()
      .references(() => ghDeployments.id, { onDelete: 'cascade' }),
    state: text('state').notNull(),
    environment: text('environment'),
    environmentUrl: text('environment_url'),
    creatorId: integer('creator_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at'),
    updatedAt: text('updated_at'),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [index('gh_deployment_statuses_deployment_idx').on(t.deploymentId)],
);

export const ghStatuses = sqliteTable(
  'gh_statuses',
  {
    id: integer('id').primaryKey(),
    repoId: integer('repo_id')
      .notNull()
      .references(() => ghRepositories.id, { onDelete: 'cascade' }),
    sha: text('sha').notNull(),
    state: text('state').notNull(),
    context: text('context'),
    description: text('description'),
    targetUrl: text('target_url'),
    creatorId: integer('creator_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at'),
    updatedAt: text('updated_at'),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [index('gh_statuses_sha_idx').on(t.sha)],
);
