import type { Command } from 'commander';
import { startServer } from '../server/app.js';
import { createChildLogger } from '../util/logger.js';

const log = createChildLogger({ cmd: 'serve' });

export interface ServeOptions {
  port: number;
  db: string;
  config: string;
  staticDir?: string;
}

export async function runServe(opts: ServeOptions): Promise<void> {
  try {
    const { close } = await startServer({
      dbPath: opts.db,
      configPath: opts.config,
      port: opts.port,
      staticDir: opts.staticDir,
    });
    log.info(`dev-metrics listening on http://localhost:${opts.port} — press Ctrl-C to stop`);
    // Wait for SIGINT
    await new Promise<void>((resolve) => {
      process.on('SIGINT', () => resolve());
      process.on('SIGTERM', () => resolve());
    });
    await close();
  } catch (e) {
    log.error({ err: (e as Error).message }, 'serve failed');
    process.exit(1);
  }
}

export function registerServeCommand(program: Command): void {
  program
    .command('serve')
    .description('Start the local dev-metrics HTTP server and dashboard')
    .option('-p, --port <port>', 'port to listen on', (v) => Number.parseInt(v, 10), 4711)
    .option('--static-dir <path>', 'directory containing built web assets (override default)')
    .action(async (opts: { port: number; staticDir?: string }) => {
      const globalOpts = program.opts<{ db: string; config: string }>();
      await runServe({
        port: opts.port,
        db: globalOpts.db,
        config: globalOpts.config,
        staticDir: opts.staticDir,
      });
    });
}
