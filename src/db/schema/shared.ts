import { sql } from 'drizzle-orm';
import { integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable(
  'users',
  {
    id: integer('id').primaryKey(),
    login: text('login').notNull(),
    type: text('type'), // User | Bot | Organization
    name: text('name'),
    email: text('email'),
    rawJson: text('raw_json').notNull().default('{}'),
  },
  (t) => [uniqueIndex('users_login_idx').on(t.login)],
);

export const teams = sqliteTable(
  'teams',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    timezone: text('timezone').notNull().default('Etc/UTC'),
    workingDays: text('working_days'),
    workingHours: text('working_hours'),
    holidaysJson: text('holidays_json'),
  },
  (t) => [uniqueIndex('teams_name_idx').on(t.name)],
);

export const teamMembers = sqliteTable(
  'team_members',
  {
    teamId: integer('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.userId] })],
);

export const userMapping = sqliteTable('user_mapping', {
  githubUserId: integer('github_user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  jiraAccountId: text('jira_account_id'),
  confidence: text('confidence'), // email-exact | manual | heuristic
  verified: integer('verified', { mode: 'boolean' }).notNull().default(false),
});

export const syncWatermarks = sqliteTable(
  'sync_watermarks',
  {
    resourceKind: text('resource_kind').notNull(),
    scopeKey: text('scope_key').notNull(),
    lastUpdatedAt: text('last_updated_at'),
    lastCursor: text('last_cursor'),
  },
  (t) => [primaryKey({ columns: [t.resourceKind, t.scopeKey] })],
);

export const httpCache = sqliteTable('http_cache', {
  url: text('url').primaryKey(),
  etag: text('etag'),
  lastModified: text('last_modified'),
  fetchedAt: text('fetched_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  bodyJson: text('body_json'),
});
