import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Config } from '../config/schema.js';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { teamMembers, teams, userMapping, users } from '../db/schema.js';
import { seedTeams } from './seed-teams.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-seed-teams-'));
  const path = join(dir, 't.db');
  await runMigrations(path);
  h = await openDatabase(path);
});
afterEach(() => h.close());

const baseCfg: Config = {
  filters: { excludeBots: true },
  teams: [],
  deploy: [],
  flow: { columnRoles: [] },
};

describe('seedTeams', () => {
  it('upserts team rows + replaces members on each call (idempotent)', async () => {
    await h.db.insert(users).values([
      { id: 1, login: 'alice', rawJson: '{}' },
      { id: 2, login: 'bob', rawJson: '{}' },
      { id: 3, login: 'carol', rawJson: '{}' },
    ]);

    const cfg1: Config = {
      ...baseCfg,
      teams: [
        {
          name: 'platform',
          timezone: 'Etc/UTC',
          members: [{ githubLogin: 'alice' }, { githubLogin: 'bob' }],
        },
      ],
    };
    const r1 = await seedTeams(h.db, cfg1);
    expect(r1.teams).toBe(1);
    expect(r1.membersResolved).toBe(2);
    expect(r1.membersUnresolved).toBe(0);

    // Second invocation removes bob, adds carol — members should mirror config.
    const cfg2: Config = {
      ...baseCfg,
      teams: [
        {
          name: 'platform',
          timezone: 'Etc/UTC',
          members: [{ githubLogin: 'alice' }, { githubLogin: 'carol' }],
        },
      ],
    };
    await seedTeams(h.db, cfg2);

    const [team] = await h.db.select().from(teams).where(eq(teams.name, 'platform'));
    if (!team) throw new Error('expected platform team to exist');
    const tms = await h.db.select().from(teamMembers).where(eq(teamMembers.teamId, team.id));
    expect(tms.map((m) => m.userId).sort()).toEqual([1, 3]);
  });

  it('resolves by email (case-insensitive) when githubLogin is absent', async () => {
    await h.db
      .insert(users)
      .values({ id: 9, login: 'dave', email: 'Dave@Example.COM', rawJson: '{}' });

    const cfg: Config = {
      ...baseCfg,
      teams: [
        {
          name: 'sec',
          timezone: 'Etc/UTC',
          members: [{ email: 'dave@example.com' }],
        },
      ],
    };
    const r = await seedTeams(h.db, cfg);
    expect(r.membersResolved).toBe(1);
  });

  it('resolves by jiraAccountId via user_mapping', async () => {
    await h.db.insert(users).values({ id: 7, login: 'eve', rawJson: '{}' });
    await h.db.insert(userMapping).values({
      githubUserId: 7,
      jiraAccountId: 'jira-eve',
      verified: true,
    });

    const cfg: Config = {
      ...baseCfg,
      teams: [
        {
          name: 'data',
          timezone: 'Etc/UTC',
          members: [{ jiraAccountId: 'jira-eve' }],
        },
      ],
    };
    const r = await seedTeams(h.db, cfg);
    expect(r.membersResolved).toBe(1);
  });

  it('counts unresolvable members but does not throw', async () => {
    const cfg: Config = {
      ...baseCfg,
      teams: [
        {
          name: 'ghosts',
          timezone: 'Etc/UTC',
          members: [{ githubLogin: 'nobody' }, { email: 'nobody@example.com' }],
        },
      ],
    };
    const r = await seedTeams(h.db, cfg);
    expect(r.teams).toBe(1);
    expect(r.membersResolved).toBe(0);
    expect(r.membersUnresolved).toBe(2);
  });
});
