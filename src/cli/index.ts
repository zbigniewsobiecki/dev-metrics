import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { registerInitCommand } from './init.js';
import { registerMaintenanceCommand } from './maintenance.js';
import { registerQueryCommands } from './query/register.js';
import { registerServeCommand } from './serve.js';
import { registerSyncCommand } from './sync.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function readPackageVersion(): Promise<string> {
  try {
    const raw = await readFile(join(__dirname, '../../package.json'), 'utf-8');
    const pkg = JSON.parse(raw) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export async function buildProgram(): Promise<Command> {
  const version = await readPackageVersion();
  const program = new Command('dev-metrics')
    .description('Local-first SDLC metrics platform (GitHub + Jira analytics)')
    .version(version)
    .option('-v, --verbose', 'verbose logging')
    .option('--db <path>', 'SQLite database path', process.env.DEV_METRICS_DB ?? './dev-metrics.db')
    .option(
      '--config <path>',
      'config file path',
      process.env.DEV_METRICS_CONFIG ?? './dev-metrics.config.yaml',
    );

  registerInitCommand(program);
  registerSyncCommand(program);
  registerServeCommand(program);
  registerMaintenanceCommand(program);
  registerQueryCommands(program);

  return program;
}

// Direct execution entry point
if (import.meta.url === `file://${process.argv[1]}`) {
  buildProgram()
    .then((p) => p.parseAsync(process.argv))
    .catch((err) => {
      // eslint-disable-next-line no-console
      console.error(err);
      process.exit(1);
    });
}
