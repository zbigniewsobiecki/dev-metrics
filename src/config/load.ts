import { readFile, writeFile } from 'node:fs/promises';
import { parse as parseYaml } from 'yaml';
import { type Config, ConfigSchema } from './schema.js';

/**
 * Walk the parsed YAML tree, expanding ${VAR} placeholders in string leaves.
 */
function expandEnvVars(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(/\$\{([A-Z_][A-Z0-9_]*)\}/gi, (_m, name: string) => {
      const v = process.env[name];
      if (v === undefined) {
        throw new Error(`config references unset environment variable: ${name}`);
      }
      return v;
    });
  }
  if (Array.isArray(value)) {
    return value.map(expandEnvVars);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = expandEnvVars(v);
    }
    return out;
  }
  return value;
}

export async function loadConfig(path: string): Promise<Config> {
  const raw = await readFile(path, 'utf-8');
  const parsed = parseYaml(raw) ?? {};
  const expanded = expandEnvVars(parsed);
  return ConfigSchema.parse(expanded);
}

const EXAMPLE_YAML = `# dev-metrics configuration
# Copy to dev-metrics.config.yaml and edit.

github:
  repos:
    - owner/repo1

jira:
  baseUrl: https://your-domain.atlassian.net
  projects:
    - ABC

teams:
  - name: platform
    timezone: Etc/UTC
    workingDays: [1, 2, 3, 4, 5]
    workingHours: [9, 17]
    members: []

deploy:
  - repo: owner/repo1
    strategy: default-branch-merges

filters:
  excludeBots: true
`;

export async function writeExampleConfig(path: string): Promise<void> {
  await writeFile(path, EXAMPLE_YAML, 'utf-8');
}
