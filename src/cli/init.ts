import { constants, existsSync } from 'node:fs';
import { access } from 'node:fs/promises';
import type { Command } from 'commander';
import prompts from 'prompts';
import { writeExampleConfig } from '../config/load.js';
import { type CredentialStore, createCredentialStore } from '../credentials/keyring.js';
import { runMigrations } from '../db/migrate.js';
import { createClient, GitHubAuthError } from '../github/client.js';
import { validateGitHubToken } from '../github/validate.js';
import { createJiraClient, JiraAuthError } from '../jira/client.js';
import { validateJiraCredentials } from '../jira/validate.js';
import { createChildLogger } from '../util/logger.js';

const log = createChildLogger({ cmd: 'init' });

export interface InitOptions {
  force?: boolean;
  skipPrompts?: boolean;
  skipValidation?: boolean;
  db: string;
  config: string;
  credentialStore?: CredentialStore;
  promptImpl?: typeof prompts;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function validateGithubIfPresent(token: string | null): Promise<void> {
  if (!token) return;
  try {
    const client = createClient({ token });
    const res = await validateGitHubToken(client);
    log.info({ login: res.login, scopes: res.scopes }, 'GitHub token validated');
    for (const w of res.warnings) log.warn({ w }, 'GitHub token warning');
  } catch (e) {
    if (e instanceof GitHubAuthError) {
      log.error(
        { err: e.message },
        'GitHub token invalid — regenerate at https://github.com/settings/tokens',
      );
      throw e;
    }
    throw e;
  }
}

export async function runInit(opts: InitOptions): Promise<void> {
  const credentialStore = opts.credentialStore ?? createCredentialStore();
  const promptImpl = opts.promptImpl ?? prompts;

  if ((await exists(opts.config)) && !opts.force && !opts.skipPrompts) {
    const { overwrite } = (await promptImpl({
      type: 'confirm',
      name: 'overwrite',
      message: `${opts.config} exists — overwrite the example config?`,
      initial: false,
    })) as { overwrite?: boolean };
    if (!overwrite) {
      log.info('leaving existing config intact');
    } else {
      await writeExampleConfig(opts.config);
      log.info({ path: opts.config }, 'wrote example config');
    }
  } else if (!(await exists(opts.config)) || opts.force) {
    await writeExampleConfig(opts.config);
    log.info({ path: opts.config }, 'wrote example config');
  }

  let ghToken: string | null = null;

  if (!opts.skipPrompts) {
    const r1 = (await promptImpl({
      type: 'password',
      name: 'ghToken',
      message: 'GitHub token (leave empty to skip):',
    })) as { ghToken?: string };
    if (r1.ghToken) {
      await credentialStore.store('github', 'token', r1.ghToken);
      ghToken = r1.ghToken;
      log.info('stored GitHub token in keychain');
    }

    const r2 = (await promptImpl([
      {
        type: 'text',
        name: 'jiraBaseUrl',
        message: 'Jira base URL (e.g. https://acme.atlassian.net, leave empty to skip):',
      },
      {
        type: (prev: unknown) => (prev ? 'text' : null),
        name: 'jiraEmail',
        message: 'Jira account email:',
      },
      {
        type: (prev: unknown) => (prev ? 'password' : null),
        name: 'jiraToken',
        message: 'Jira API token:',
      },
    ])) as { jiraBaseUrl?: string; jiraEmail?: string; jiraToken?: string };

    if (r2.jiraBaseUrl && r2.jiraEmail && r2.jiraToken) {
      await credentialStore.store('jira', 'baseUrl', r2.jiraBaseUrl);
      await credentialStore.store('jira', 'email', r2.jiraEmail);
      await credentialStore.store('jira', 'token', r2.jiraToken);
      log.info('stored Jira credentials in keychain');
    }
  } else {
    ghToken = await credentialStore.retrieve('github', 'token');
  }

  if (ghToken && !opts.skipPrompts && !opts.skipValidation) {
    try {
      await validateGithubIfPresent(ghToken);
    } catch {
      // continue — user may wish to keep proceeding with init even if token invalid
    }
  }

  if (!opts.skipPrompts && !opts.skipValidation) {
    const jBase = await credentialStore.retrieve('jira', 'baseUrl');
    const jEmail = await credentialStore.retrieve('jira', 'email');
    const jToken = await credentialStore.retrieve('jira', 'token');
    if (jBase && jEmail && jToken) {
      try {
        const jc = createJiraClient({ baseUrl: jBase, email: jEmail, token: jToken });
        const res = await validateJiraCredentials(jc);
        log.info(
          { accountId: res.accountId, displayName: res.displayName },
          'Jira credentials validated',
        );
      } catch (e) {
        if (e instanceof JiraAuthError) {
          log.error(
            { err: e.message },
            'Jira credentials invalid — regenerate token at https://id.atlassian.com/manage-profile/security/api-tokens',
          );
        } else {
          log.warn({ err: (e as Error).message }, 'Jira validation failed');
        }
      }
    }
  }

  if (existsSync(opts.db) && opts.force) {
    // keep existing — migrations are idempotent
  }
  const r = await runMigrations(opts.db);
  log.info({ db: opts.db, applied: r.applied.length }, 'database ready');
  log.info('init complete');
}

export function registerInitCommand(program: Command): void {
  program
    .command('init')
    .description('Initialize project config, credentials, and local SQLite DB')
    .option('-f, --force', 'overwrite existing config without prompting')
    .option('--skip-prompts', 'skip interactive credential prompts (CI-friendly)')
    .action(async (opts: { force?: boolean; skipPrompts?: boolean }) => {
      const globalOpts = program.opts<{ db: string; config: string }>();
      await runInit({
        force: opts.force,
        skipPrompts: opts.skipPrompts,
        db: globalOpts.db,
        config: globalOpts.config,
      });
    });
}
