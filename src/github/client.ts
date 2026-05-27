import { paginateGraphQL } from '@octokit/plugin-paginate-graphql';
import { retry } from '@octokit/plugin-retry';
import { throttling } from '@octokit/plugin-throttling';
import { Octokit } from 'octokit';
import { createChildLogger } from '../util/logger.js';

const log = createChildLogger({ component: 'github-client' });

export class GitHubAuthError extends Error {
  public readonly authCause?: unknown;
  constructor(message: string, authCause?: unknown) {
    super(message);
    this.name = 'GitHubAuthError';
    this.authCause = authCause;
  }
}

export interface GitHubClientOptions {
  token: string;
  userAgent?: string;
}

// We declare the composed type as the base `Octokit` — the behavioral plugins
// (throttling, retry, paginate-graphql) don't add methods we reference from
// typed code paths, and the base already exposes `.rest.*`, `.request`, `.paginate`, `.graphql`.
const ComposedOctokit = Octokit.plugin(paginateGraphQL, throttling, retry);

export type GitHubOctokit = Octokit;

export function createClient(opts: GitHubClientOptions): GitHubOctokit {
  const { token, userAgent = 'dev-metrics/0.1' } = opts;
  if (!token) {
    throw new GitHubAuthError('GitHub token is required');
  }
  return new ComposedOctokit({
    auth: token,
    userAgent,
    throttle: {
      onRateLimit: (retryAfter, options, _octokit, retryCount) => {
        log.warn(
          { retryAfter, method: options.method, url: options.url, retryCount },
          'GitHub primary rate limit',
        );
        return retryCount < 2;
      },
      onSecondaryRateLimit: (retryAfter, options, _octokit, retryCount) => {
        log.warn(
          { retryAfter, method: options.method, url: options.url, retryCount },
          'GitHub secondary rate limit',
        );
        return retryCount < 1;
      },
    },
    retry: { doNotRetry: [429] },
  });
}
