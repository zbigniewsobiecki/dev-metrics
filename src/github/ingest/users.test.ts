import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../../db/client.js';
import { runMigrations } from '../../db/migrate.js';
import { users } from '../../db/schema.js';
import { isBotLogin, upsertUser } from './users.js';

describe('upsertUser', () => {
  let h: DatabaseHandle;

  beforeEach(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-u-'));
    const path = join(dir, 't.db');
    await runMigrations(path);
    h = await openDatabase(path);
  });

  it('inserts and upserts a user', async () => {
    const id = await upsertUser(h.db, { id: 1, login: 'alice', type: 'User' });
    expect(id).toBe(1);
    const [row] = await h.db.select().from(users).where(eq(users.id, 1));
    expect(row?.login).toBe('alice');
    expect(row?.type).toBe('User');

    await upsertUser(h.db, { id: 1, login: 'alice', type: 'User', name: 'Alice A.' });
    const [row2] = await h.db.select().from(users).where(eq(users.id, 1));
    expect(row2?.name).toBe('Alice A.');
  });

  it('infers Bot type from [bot] suffix when type missing', async () => {
    await upsertUser(h.db, { id: 2, login: 'dependabot[bot]' });
    const [row] = await h.db.select().from(users).where(eq(users.id, 2));
    expect(row?.type).toBe('Bot');
  });

  it('returns null for null / missing id inputs', async () => {
    expect(await upsertUser(h.db, null)).toBeNull();
    expect(await upsertUser(h.db, { login: 'nope' })).toBeNull();
  });

  it('preserves existing name/email when subsequent upsert has nulls', async () => {
    await upsertUser(h.db, { id: 3, login: 'bob', name: 'Bob', email: 'bob@x.com' });
    await upsertUser(h.db, { id: 3, login: 'bob' }); // null name + email
    const [row] = await h.db.select().from(users).where(eq(users.id, 3));
    expect(row?.name).toBe('Bob');
    expect(row?.email).toBe('bob@x.com');
  });
});

describe('isBotLogin', () => {
  it('detects [bot] suffix', () => {
    expect(isBotLogin('dependabot[bot]')).toBe(true);
    expect(isBotLogin('alice')).toBe(false);
  });
});
