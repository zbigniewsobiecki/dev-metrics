import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Database as BetterSqliteDatabase } from 'better-sqlite3';
import { openDatabase } from './client.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const MIGRATIONS_DIR = join(__dirname, 'migrations');

function ensureMigrationsTable(sqlite: BetterSqliteDatabase): void {
  sqlite.exec(
    `CREATE TABLE IF NOT EXISTS _migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  );
}

function appliedIds(sqlite: BetterSqliteDatabase): Set<string> {
  const rows = sqlite.prepare(`SELECT id FROM _migrations`).all() as { id: string }[];
  return new Set(rows.map((r) => r.id));
}

export async function runMigrations(path: string): Promise<{ applied: string[] }> {
  const { sqlite, close } = await openDatabase(path);
  try {
    ensureMigrationsTable(sqlite);
    const applied = appliedIds(sqlite);
    const applied2: string[] = [];

    if (!existsSync(MIGRATIONS_DIR)) {
      return { applied: [] };
    }

    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();

    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = await readFile(join(MIGRATIONS_DIR, file), 'utf-8');
      // Split on `--> statement-breakpoint` per drizzle-kit convention; fallback to whole file.
      const statements = sql.includes('--> statement-breakpoint')
        ? sql.split('--> statement-breakpoint')
        : [sql];
      const tx = sqlite.transaction(() => {
        for (const stmt of statements) {
          const trimmed = stmt.trim();
          if (!trimmed) continue;
          sqlite.exec(trimmed);
        }
        sqlite.prepare(`INSERT INTO _migrations (id) VALUES (?)`).run(file);
      });
      tx();
      applied2.push(file);
    }

    return { applied: applied2 };
  } finally {
    close();
  }
}

// CLI entrypoint
if (import.meta.url === `file://${process.argv[1]}`) {
  const { createChildLogger } = await import('../util/logger.js');
  const log = createChildLogger({ cmd: 'migrate' });
  const dbPath = process.env.DEV_METRICS_DB ?? './dev-metrics.db';
  runMigrations(dbPath)
    .then((r) => {
      log.info({ count: r.applied.length, applied: r.applied }, 'migrations applied');
    })
    .catch((err) => {
      log.error({ err }, 'migration failed');
      process.exit(1);
    });
}
