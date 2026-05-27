import type { Config } from '../../config/schema.js';
import { type DatabaseHandle, openDatabase } from '../../db/client.js';
import { ExitCode } from './exit-codes.js';
import {
  detectFormat,
  type OutputFormat,
  shouldUseColor,
  shouldUseUnicode,
} from './output-target.js';

/** Thrown when a prerequisite the user can fix is missing (e.g., no Jira board configured). */
export class PrereqMissingError extends Error {
  override name = 'PrereqMissingError';
}

/** Thrown when the user's invocation is malformed (unknown metric, bad flag). */
export class UsageError extends Error {
  override name = 'UsageError';
}

export interface RunOptions {
  dbPath: string;
  config: Config;
  env: NodeJS.ProcessEnv;
  tty: boolean;
  noColor: boolean;
  /** Explicit --json / --table / --csv override; undefined → TTY-aware auto. */
  explicitFormat?: OutputFormat;
}

export interface CommandContext {
  db: DatabaseHandle['db'];
  sqlite: DatabaseHandle['sqlite'];
  config: Config;
  env: NodeJS.ProcessEnv;
  format: OutputFormat;
  color: boolean;
  unicode: boolean;
  /** Writes prereq warnings / error messages to stderr; stdout stays clean. */
  stderr(line: string): void;
}

/**
 * Opens the DB, resolves output preferences, invokes the callback, and maps
 * thrown errors to exit codes. Always closes the DB in a finally block.
 *
 * Empty `sync_watermarks` → exit 4 before the callback runs (parallel to the
 * server's refuse-to-start behaviour). Callers never need to validate init.
 */
export async function runCommand(
  opts: RunOptions,
  fn: (ctx: CommandContext) => Promise<void>,
): Promise<void> {
  const handle = await openDatabase(opts.dbPath);
  try {
    // Refuse to operate on an un-synced DB so scripts fail loudly instead of
    // silently returning empty results.
    const rows = handle.sqlite.prepare('SELECT COUNT(*) as c FROM sync_watermarks').get() as {
      c: number;
    };
    if (rows.c === 0) {
      process.stderr.write(
        'error: database has not been synced yet. Run `dev-metrics sync` first.\n',
      );
      process.exitCode = ExitCode.NotInitialized;
      return;
    }

    const ctx: CommandContext = {
      db: handle.db,
      sqlite: handle.sqlite,
      config: opts.config,
      env: opts.env,
      format: detectFormat({ tty: opts.tty, explicit: opts.explicitFormat }),
      color: shouldUseColor({ tty: opts.tty, noColor: opts.noColor }),
      unicode: shouldUseUnicode({ lang: opts.env.LANG, lcAll: opts.env.LC_ALL }),
      stderr: (line) => process.stderr.write(`${line}\n`),
    };

    await fn(ctx);
  } catch (err) {
    if (err instanceof PrereqMissingError) {
      process.stderr.write(`prereq missing: ${err.message}\n`);
      process.exitCode = ExitCode.PrereqMissing;
    } else if (err instanceof UsageError) {
      process.stderr.write(`error: ${err.message}\n`);
      process.exitCode = ExitCode.Misuse;
    } else {
      process.stderr.write(`error: ${(err as Error).message}\n`);
      process.exitCode = ExitCode.UnexpectedError;
    }
  } finally {
    handle.close();
  }
}
