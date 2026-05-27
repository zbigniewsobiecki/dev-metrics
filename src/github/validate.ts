import type { GitHubOctokit } from './client.js';
import { GitHubAuthError } from './client.js';

export interface ValidationResult {
  login: string;
  scopes: string[];
  warnings: string[];
}

const RECOMMENDED_SCOPES = ['repo', 'read:org', 'read:user'];

export async function validateGitHubToken(client: GitHubOctokit): Promise<ValidationResult> {
  try {
    const resp = await client.request('GET /user');
    const login = (resp.data as { login: string }).login;
    const rawScopes = (resp.headers['x-oauth-scopes'] as string | undefined) ?? '';
    const scopes = rawScopes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const warnings: string[] = [];
    if (scopes.length > 0) {
      const missing = RECOMMENDED_SCOPES.filter((s) => !scopes.includes(s));
      if (missing.length > 0) {
        warnings.push(`token missing recommended scopes: ${missing.join(', ')}`);
      }
    }
    return { login, scopes, warnings };
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 401) {
      throw new GitHubAuthError('GitHub token is invalid or expired', err);
    }
    throw err;
  }
}
