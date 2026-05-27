import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { syncWatermarks } from '../db/schema.js';

export async function readWatermark(db: Db, kind: string, scope: string): Promise<string | null> {
  const rows = await db
    .select({ last: syncWatermarks.lastUpdatedAt })
    .from(syncWatermarks)
    .where(and(eq(syncWatermarks.resourceKind, kind), eq(syncWatermarks.scopeKey, scope)))
    .limit(1);
  return rows[0]?.last ?? null;
}

export async function writeWatermark(
  db: Db,
  kind: string,
  scope: string,
  lastUpdatedAt: string,
  cursor?: string,
): Promise<void> {
  await db
    .insert(syncWatermarks)
    .values({ resourceKind: kind, scopeKey: scope, lastUpdatedAt, lastCursor: cursor })
    .onConflictDoUpdate({
      target: [syncWatermarks.resourceKind, syncWatermarks.scopeKey],
      set: { lastUpdatedAt, lastCursor: cursor ?? null },
    });
}

export async function bumpWatermark(
  db: Db,
  kind: string,
  scope: string,
  candidate: string,
): Promise<void> {
  const current = await readWatermark(db, kind, scope);
  if (current === null || candidate > current) {
    await writeWatermark(db, kind, scope, candidate);
  }
}

export async function resetWatermark(db: Db, kind: string, scope: string): Promise<void> {
  await db
    .delete(syncWatermarks)
    .where(and(eq(syncWatermarks.resourceKind, kind), eq(syncWatermarks.scopeKey, scope)));
}
