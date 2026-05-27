import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { teamMembers, teams, userMapping, users } from '../db/schema.js';
import { resolveTeamUserIds } from './team-scope.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-team-scope-'));
  const path = join(dir, 't.db');
  await runMigrations(path);
  h = await openDatabase(path);
});

afterEach(() => h.close());

describe('resolveTeamUserIds', () => {
  it('returns null when team name is null/undefined', async () => {
    expect(await resolveTeamUserIds(h.db, null)).toBeNull();
    expect(await resolveTeamUserIds(h.db, undefined)).toBeNull();
    expect(await resolveTeamUserIds(h.db, '')).toBeNull();
  });

  it('returns empty arrays for an unknown team name (filter matches nothing)', async () => {
    // Crucial: this is NOT null. Returning null would silently disable the filter
    // and show the user every author — worse than an empty result they can debug.
    expect(await resolveTeamUserIds(h.db, 'ghost-team')).toEqual({
      githubUserIds: [],
      jiraAccountIds: [],
    });
  });

  it('returns empty arrays for known team with zero members', async () => {
    await h.db.insert(teams).values({ id: 1, name: 'empty', timezone: 'Etc/UTC' });
    const r = await resolveTeamUserIds(h.db, 'empty');
    expect(r).toEqual({ githubUserIds: [], jiraAccountIds: [] });
  });

  it('joins teams → team_members → users for github ids and through user_mapping for jira', async () => {
    await h.db.insert(users).values([
      { id: 10, login: 'alice', rawJson: '{}' },
      { id: 11, login: 'bob', rawJson: '{}' },
    ]);
    await h.db.insert(userMapping).values({
      githubUserId: 10,
      jiraAccountId: 'jira-alice',
      verified: true,
    });
    // bob has no jira mapping → should be omitted from jira ids
    await h.db.insert(teams).values({ id: 5, name: 'platform', timezone: 'Etc/UTC' });
    await h.db.insert(teamMembers).values([
      { teamId: 5, userId: 10 },
      { teamId: 5, userId: 11 },
    ]);

    const r = await resolveTeamUserIds(h.db, 'platform');
    expect(r).not.toBeNull();
    expect(r?.githubUserIds.sort()).toEqual([10, 11]);
    expect(r?.jiraAccountIds).toEqual(['jira-alice']);
  });
});
