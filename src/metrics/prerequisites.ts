import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { jiraBoardColumns } from '../db/schema.js';
import { resolveDeployEvents } from './deploy-signal.js';

export interface PrereqResult {
  id: string;
  ok: boolean;
  source?: string;
  reason?: string;
  evidence?: Record<string, unknown>;
}

export interface PrereqContext {
  repoFullName?: string;
  from?: string;
  to?: string;
  boardId?: number;
  projectKey?: string;
}

export async function checkPrereq(id: string, ctx: PrereqContext, db: Db): Promise<PrereqResult> {
  switch (id) {
    case 'deploy-signal-available': {
      if (!ctx.repoFullName || !ctx.from || !ctx.to) {
        return { id, ok: false, reason: 'missing repo/from/to' };
      }
      const res = await resolveDeployEvents(db, {
        repoFullName: ctx.repoFullName,
        from: ctx.from,
        to: ctx.to,
      });
      return {
        id,
        ok: res.events.length > 0,
        source: res.source,
        reason: res.reason,
        evidence: { events: res.events.length },
      };
    }
    case 'workflow-has-waiting-states': {
      if (!ctx.boardId) return { id, ok: false, reason: 'missing boardId' };
      // A board has "waiting states" if any non-first, non-last column
      // is tagged with 'waiting' in its name (convention).
      const rows = await db
        .select({ name: jiraBoardColumns.name })
        .from(jiraBoardColumns)
        .where(eq(jiraBoardColumns.boardId, ctx.boardId));
      const hasWait = rows.some((r) => /wait|block|stuck|queue/i.test(r.name));
      return {
        id,
        ok: hasWait,
        reason: hasWait ? undefined : 'no board column matches a waiting convention',
        evidence: { columns: rows.map((r) => r.name) },
      };
    }
    case 'work-type-mapping': {
      // Stub: assume ok for now. A richer check could inspect the config for workTypeMap.
      return { id, ok: true };
    }
    default:
      return { id, ok: false, reason: `unknown prereq: ${id}` };
  }
}

export { sql };
