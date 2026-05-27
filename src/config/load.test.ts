import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig, writeExampleConfig } from './load.js';

async function withTmpConfig(content: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-test-'));
  const p = join(dir, 'dev-metrics.config.yaml');
  await writeFile(p, content, 'utf-8');
  return p;
}

describe('loadConfig', () => {
  const originalEnv = { ...process.env };
  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('loads a minimal valid config', async () => {
    const p = await withTmpConfig(`
teams:
  - name: alpha
    members:
      - githubLogin: alice
`);
    const cfg = await loadConfig(p);
    expect(cfg.teams[0]?.name).toBe('alpha');
    expect(cfg.teams[0]?.timezone).toBe('Etc/UTC');
    expect(cfg.filters.excludeBots).toBe(true);
  });

  it('rejects a config missing required fields with a readable error', async () => {
    const p = await withTmpConfig(`
teams:
  - members: []
`);
    await expect(loadConfig(p)).rejects.toThrow();
  });

  it('rejects unknown top-level keys (strict)', async () => {
    const p = await withTmpConfig(`
weird: true
teams: []
`);
    await expect(loadConfig(p)).rejects.toThrow();
  });

  it('expands environment variables of the form dollar-curly VAR', async () => {
    process.env.TEST_JIRA_URL = 'https://test.atlassian.net';
    const p = await withTmpConfig(`
jira:
  baseUrl: \${TEST_JIRA_URL}
  projects:
    - ABC
teams: []
`);
    const cfg = await loadConfig(p);
    expect(cfg.jira?.baseUrl).toBe('https://test.atlassian.net');
  });

  it('throws when referenced env var is unset', async () => {
    delete process.env.NOPE_NOT_SET;
    const p = await withTmpConfig(`
jira:
  baseUrl: \${NOPE_NOT_SET}
  projects: []
teams: []
`);
    await expect(loadConfig(p)).rejects.toThrow(/NOPE_NOT_SET/);
  });
});

describe('writeExampleConfig', () => {
  it('writes a valid example that can be loaded back', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-example-'));
    const p = join(dir, 'example.yaml');
    await writeExampleConfig(p);
    const read = await readFile(p, 'utf-8');
    expect(read).toContain('github:');
    expect(read).toContain('jira:');
    expect(read).toContain('teams:');
    const cfg = await loadConfig(p);
    expect(cfg.teams[0]?.name).toBe('platform');
  });
});
