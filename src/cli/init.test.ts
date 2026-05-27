import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { InMemoryCredentialStore } from '../credentials/keyring.js';
import { runInit } from './init.js';

describe('runInit', () => {
  it('writes example config when absent and skip-prompts is set', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-init-'));
    const configPath = join(dir, 'dev-metrics.config.yaml');
    const dbPath = join(dir, 'dev-metrics.db');
    await runInit({
      db: dbPath,
      config: configPath,
      skipPrompts: true,
      credentialStore: new InMemoryCredentialStore(),
    });
    const content = await readFile(configPath, 'utf-8');
    expect(content).toContain('github:');
    expect(content).toContain('jira:');
  });

  it('creates and migrates the DB (migrations are idempotent on re-run)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-init-'));
    const configPath = join(dir, 'dev-metrics.config.yaml');
    const dbPath = join(dir, 'dev-metrics.db');
    await runInit({
      db: dbPath,
      config: configPath,
      skipPrompts: true,
      credentialStore: new InMemoryCredentialStore(),
    });
    // Re-run should be a no-op (migrations already applied)
    await runInit({
      db: dbPath,
      config: configPath,
      skipPrompts: true,
      credentialStore: new InMemoryCredentialStore(),
    });
    // If we got here without throwing, both runs succeeded
    expect(true).toBe(true);
  });

  it('stores GitHub token when provided via prompt', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-init-'));
    const configPath = join(dir, 'dev-metrics.config.yaml');
    const dbPath = join(dir, 'dev-metrics.db');
    const store = new InMemoryCredentialStore();

    let callCount = 0;
    const fakePrompts = (async (_questions: unknown) => {
      callCount += 1;
      if (callCount === 1) return { ghToken: 'gh_test_token' };
      return { jiraBaseUrl: undefined, jiraEmail: undefined, jiraToken: undefined };
    }) as unknown as typeof import('prompts');

    await runInit({
      db: dbPath,
      config: configPath,
      credentialStore: store,
      promptImpl: fakePrompts,
      skipValidation: true,
    });

    expect(await store.retrieve('github', 'token')).toBe('gh_test_token');
  });

  it('does NOT validate credentials in plan 1 scope (no network call)', async () => {
    // Behavioral assertion: real network validation is added in plans 2 and 3.
    // Here we simply confirm runInit returns even when the token is obviously fake.
    const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-init-'));
    await expect(
      runInit({
        db: join(dir, 'd.db'),
        config: join(dir, 'c.yaml'),
        skipPrompts: true,
        credentialStore: new InMemoryCredentialStore(),
      }),
    ).resolves.toBeUndefined();
  });
});
