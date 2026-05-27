import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { ghCommits, ghPullRequests } from './github.js';

export const jiraProjects = sqliteTable(
  'jira_projects',
  {
    id: text('id').primaryKey(),
    key: text('key').notNull(),
    name: text('name').notNull(),
    projectTypeKey: text('project_type_key'),
    simplified: integer('simplified', { mode: 'boolean' }).notNull().default(false),
    style: text('style'),
    leadAccountId: text('lead_account_id'),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [uniqueIndex('jira_projects_key_idx').on(t.key)],
);

export const jiraProjectVersions = sqliteTable('jira_project_versions', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => jiraProjects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  released: integer('released', { mode: 'boolean' }).notNull().default(false),
  releaseDate: text('release_date'),
  archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
  rawJson: text('raw_json').notNull(),
});

export const jiraProjectComponents = sqliteTable('jira_project_components', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => jiraProjects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  leadAccountId: text('lead_account_id'),
  rawJson: text('raw_json').notNull(),
});

export const jiraBoards = sqliteTable('jira_boards', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type'),
  projectId: text('project_id').references(() => jiraProjects.id, { onDelete: 'set null' }),
  filterId: integer('filter_id'),
  rawJson: text('raw_json').notNull(),
});

export const jiraBoardColumns = sqliteTable(
  'jira_board_columns',
  {
    boardId: integer('board_id')
      .notNull()
      .references(() => jiraBoards.id, { onDelete: 'cascade' }),
    ordinal: integer('ordinal').notNull(),
    name: text('name').notNull(),
    statusIdsJson: text('status_ids_json').notNull().default('[]'),
    minWip: integer('min_wip'),
    maxWip: integer('max_wip'),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.ordinal] })],
);

export const jiraSprints = sqliteTable('jira_sprints', {
  id: integer('id').primaryKey(),
  originBoardId: integer('origin_board_id').references(() => jiraBoards.id, {
    onDelete: 'set null',
  }),
  name: text('name').notNull(),
  state: text('state'),
  goal: text('goal'),
  startDate: text('start_date'),
  endDate: text('end_date'),
  completeDate: text('complete_date'),
  createdDate: text('created_date'),
  rawJson: text('raw_json').notNull(),
});

/**
 * Snapshot of Jira's own closed-sprint report — the authoritative source for
 * committed-at-start / completed / added-mid-sprint / removed (punted) counts.
 * We mirror the five categories from `/rest/greenhopper/1.0/rapid/charts/
 * sprintreport?rapidViewId=<boardId>&sprintId=<sprintId>` so the query layer
 * reports the same numbers a PO sees in Jira's Reports UI.
 *
 * Populated only for sprints whose state became `closed`.
 */
export const jiraSprintReports = sqliteTable('jira_sprint_reports', {
  sprintId: integer('sprint_id')
    .primaryKey()
    .references(() => jiraSprints.id, { onDelete: 'cascade' }),
  boardId: integer('board_id').notNull(),
  completedCount: integer('completed_count').notNull().default(0),
  notCompletedCount: integer('not_completed_count').notNull().default(0),
  puntedCount: integer('punted_count').notNull().default(0),
  completedInAnotherSprintCount: integer('completed_in_another_sprint_count')
    .notNull()
    .default(0),
  addedDuringSprintCount: integer('added_during_sprint_count').notNull().default(0),
  fetchedAt: text('fetched_at').notNull(),
  rawJson: text('raw_json').notNull(),
});

export const jiraIssues = sqliteTable(
  'jira_issues',
  {
    id: text('id').primaryKey(),
    key: text('key').notNull(),
    projectId: text('project_id')
      .notNull()
      .references(() => jiraProjects.id, { onDelete: 'cascade' }),
    issuetype: text('issuetype'),
    statusId: text('status_id'),
    statusName: text('status_name'),
    statusCategoryKey: text('status_category_key'),
    priority: text('priority'),
    resolution: text('resolution'),
    reporterAccountId: text('reporter_account_id'),
    assigneeAccountId: text('assignee_account_id'),
    creatorAccountId: text('creator_account_id'),
    created: text('created').notNull(),
    updated: text('updated').notNull(),
    resolutiondate: text('resolutiondate'),
    duedate: text('duedate'),
    parentKey: text('parent_key'),
    storyPoints: real('story_points'),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [
    uniqueIndex('jira_issues_key_idx').on(t.key),
    index('jira_issues_project_idx').on(t.projectId),
    index('jira_issues_updated_idx').on(t.updated),
  ],
);

export const jiraIssueChangelog = sqliteTable(
  'jira_issue_changelog',
  {
    id: text('id').primaryKey(),
    issueId: text('issue_id')
      .notNull()
      .references(() => jiraIssues.id, { onDelete: 'cascade' }),
    authorAccountId: text('author_account_id'),
    created: text('created').notNull(),
    itemsJson: text('items_json').notNull(),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [
    index('jira_changelog_issue_idx').on(t.issueId),
    index('jira_changelog_created_idx').on(t.created),
  ],
);

export const jiraComments = sqliteTable(
  'jira_comments',
  {
    id: text('id').primaryKey(),
    issueId: text('issue_id')
      .notNull()
      .references(() => jiraIssues.id, { onDelete: 'cascade' }),
    authorAccountId: text('author_account_id'),
    created: text('created').notNull(),
    updated: text('updated'),
    bodyAdf: text('body_adf'),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [index('jira_comments_issue_idx').on(t.issueId)],
);

export const jiraWorklogs = sqliteTable(
  'jira_worklogs',
  {
    id: text('id').primaryKey(),
    issueId: text('issue_id')
      .notNull()
      .references(() => jiraIssues.id, { onDelete: 'cascade' }),
    authorAccountId: text('author_account_id'),
    created: text('created').notNull(),
    updated: text('updated'),
    started: text('started'),
    timeSpentSeconds: integer('time_spent_seconds'),
    rawJson: text('raw_json').notNull(),
  },
  (t) => [index('jira_worklogs_issue_idx').on(t.issueId)],
);

export const jiraUsers = sqliteTable('jira_users', {
  accountId: text('account_id').primaryKey(),
  displayName: text('display_name'),
  emailAddress: text('email_address'),
  accountType: text('account_type'),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  rawJson: text('raw_json').notNull(),
});

export const jiraFields = sqliteTable('jira_fields', {
  id: text('id').primaryKey(),
  key: text('key'),
  name: text('name').notNull(),
  custom: integer('custom', { mode: 'boolean' }).notNull().default(false),
  schemaType: text('schema_type'),
  schemaCustom: text('schema_custom'),
  rawJson: text('raw_json').notNull(),
});

// Junction tables for spec 005: Jira-issue ↔ GitHub links. `issue_key` is
// a soft FK (plain text) — extraction can produce valid keys for issues
// that were never synced, and we want the link to survive until a later
// sync hydrates the issue row.
export const jiraIssuePrLinks = sqliteTable(
  'jira_issue_pr_links',
  {
    issueKey: text('issue_key').notNull(),
    prId: integer('pr_id')
      .notNull()
      .references(() => ghPullRequests.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    confidence: text('confidence').notNull(),
    isPrimary: integer('is_primary', { mode: 'boolean' }).notNull().default(false),
    contextSnippet: text('context_snippet'),
    extractedAt: text('extracted_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.issueKey, t.prId, t.source] }),
    index('jira_issue_pr_links_issue_idx').on(t.issueKey),
    index('jira_issue_pr_links_pr_idx').on(t.prId),
  ],
);

export const jiraIssueCommitLinks = sqliteTable(
  'jira_issue_commit_links',
  {
    issueKey: text('issue_key').notNull(),
    commitSha: text('commit_sha')
      .notNull()
      .references(() => ghCommits.sha, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    confidence: text('confidence').notNull(),
    contextSnippet: text('context_snippet'),
    extractedAt: text('extracted_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.issueKey, t.commitSha, t.source] }),
    index('jira_issue_commit_links_issue_idx').on(t.issueKey),
    index('jira_issue_commit_links_commit_idx').on(t.commitSha),
  ],
);
