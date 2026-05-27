import { createChildLogger } from '../util/logger.js';

const log = createChildLogger({ component: 'jira-client' });

export class JiraAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JiraAuthError';
  }
}

export interface JiraClientOptions {
  baseUrl: string;
  email: string;
  token: string;
  maxRetries?: number;
  concurrency?: number;
}

export interface JiraRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  /** platform = /rest/api/3, agile = /rest/agile/1.0, greenhopper =
   *  /rest/greenhopper/1.0 (the legacy sprint-report endpoint still used by
   *  Jira's own Reports UI — authoritative source for committed / completed
   *  sprint counts that post-sprint changelog reconstruction cannot match). */
  api?: 'platform' | 'agile' | 'greenhopper';
}

/**
 * Minimal Jira Cloud client: Basic Auth, 429 retry with Retry-After honor,
 * bounded concurrency, and JSON parsing.
 */
export class JiraClient {
  private readonly baseUrl: string;
  private readonly authHeader: string;
  private readonly maxRetries: number;
  private readonly concurrency: number;
  private inflight = 0;
  private queue: Array<() => void> = [];

  constructor(opts: JiraClientOptions) {
    if (!opts.baseUrl || !opts.email || !opts.token) {
      throw new JiraAuthError('Jira baseUrl, email, and token are all required');
    }
    this.baseUrl = opts.baseUrl.replace(/\/$/, '');
    this.authHeader = `Basic ${Buffer.from(`${opts.email}:${opts.token}`).toString('base64')}`;
    this.maxRetries = opts.maxRetries ?? 3;
    this.concurrency = opts.concurrency ?? 8;
  }

  private async acquire(): Promise<void> {
    if (this.inflight < this.concurrency) {
      this.inflight += 1;
      return;
    }
    await new Promise<void>((resolve) => this.queue.push(resolve));
    this.inflight += 1;
  }

  private release(): void {
    this.inflight -= 1;
    const next = this.queue.shift();
    if (next) next();
  }

  private async requestAtBase<T = unknown>(
    apiBase: string,
    path: string,
    opts: JiraRequestOptions,
    nullOn404 = false,
  ): Promise<T | null> {
    await this.acquire();
    try {
      const url = new URL(`${this.baseUrl}${apiBase}${path}`);
      if (opts.query) {
        for (const [k, v] of Object.entries(opts.query)) {
          if (v !== undefined) url.searchParams.set(k, String(v));
        }
      }
      const method = opts.method ?? 'GET';
      const init: RequestInit = {
        method,
        headers: {
          Authorization: this.authHeader,
          Accept: 'application/json',
          ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(opts.body ? { body: JSON.stringify(opts.body) } : {}),
      };

      for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
        const resp = await fetch(url.toString(), init);
        if (resp.status === 401) {
          throw new JiraAuthError(`Jira 401: ${await resp.text()}`);
        }
        if (nullOn404 && resp.status === 404) {
          return null;
        }
        if (resp.status === 429) {
          const retryAfter = Number.parseInt(resp.headers.get('retry-after') ?? '5', 10);
          log.warn({ retryAfter, url: url.toString(), attempt }, 'Jira rate limit');
          if (attempt === this.maxRetries) {
            throw new Error(`Jira rate limited after ${this.maxRetries} retries`);
          }
          await new Promise((r) => setTimeout(r, retryAfter * 1000 + Math.random() * 500));
          continue;
        }
        if (resp.status >= 500 && resp.status < 600) {
          if (attempt === this.maxRetries) {
            throw new Error(`Jira ${resp.status} after ${this.maxRetries} retries`);
          }
          await new Promise((r) => setTimeout(r, 2 ** attempt * 500));
          continue;
        }
        if (!resp.ok) {
          const body = await resp.text();
          throw new Error(`Jira ${resp.status} ${resp.statusText}: ${body.slice(0, 500)}`);
        }
        if (resp.status === 204) {
          return undefined as T;
        }
        return (await resp.json()) as T;
      }
      throw new Error('unreachable');
    } finally {
      this.release();
    }
  }

  async request<T = unknown>(path: string, opts: JiraRequestOptions = {}): Promise<T> {
    const apiBase =
      opts.api === 'agile'
        ? '/rest/agile/1.0'
        : opts.api === 'greenhopper'
          ? '/rest/greenhopper/1.0'
          : '/rest/api/3';
    // Standard endpoints never null-on-404; a 404 is a real error.
    const result = await this.requestAtBase<T>(apiBase, path, opts, false);
    return result as T;
  }

  /**
   * Atlassian internal dev-status endpoint (`/rest/dev-status/latest`).
   * Returns `null` on 404 — the API returns 404 for issues with no
   * development data, which is a normal "nothing to corroborate" signal,
   * not an error.
   */
  async requestDevStatus<T = unknown>(
    path: string,
    opts: JiraRequestOptions = {},
  ): Promise<T | null> {
    return this.requestAtBase<T>('/rest/dev-status/latest', path, opts, true);
  }
}

export function createJiraClient(opts: JiraClientOptions): JiraClient {
  return new JiraClient(opts);
}
