import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createJiraClient, JiraAuthError } from './client.js';

// Mock global fetch.
const originalFetch = globalThis.fetch;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
}

describe('JiraClient.requestDevStatus', () => {
  it('builds URL with /rest/dev-status/latest base', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: [] }));
    const client = createJiraClient({
      baseUrl: 'https://x.atlassian.net',
      email: 'a@b.co',
      token: 'tok',
    });
    await client.requestDevStatus('/issue/detail', {
      query: { issueId: '123', applicationType: 'GitHub', dataType: 'branch' },
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toContain('/rest/dev-status/latest/issue/detail');
    expect(String(url)).toContain('issueId=123');
    expect(String(url)).toContain('dataType=branch');
  });

  it('reuses the same Basic auth header as standard requests', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: [] }));
    const client = createJiraClient({
      baseUrl: 'https://x.atlassian.net',
      email: 'a@b.co',
      token: 'tok',
    });
    await client.requestDevStatus('/issue/detail', {});
    const [, init] = fetchMock.mock.calls[0] ?? [];
    const authHeader = (init as RequestInit).headers as Record<string, string>;
    expect(authHeader.Authorization).toMatch(/^Basic /);
  });

  it('returns null on 404 instead of throwing', async () => {
    fetchMock.mockResolvedValueOnce(new Response('not found', { status: 404 }));
    const client = createJiraClient({
      baseUrl: 'https://x.atlassian.net',
      email: 'a@b.co',
      token: 'tok',
    });
    const result = await client.requestDevStatus('/issue/detail', {});
    expect(result).toBeNull();
  });

  it('throws JiraAuthError on 401', async () => {
    fetchMock.mockResolvedValueOnce(new Response('unauthorized', { status: 401 }));
    const client = createJiraClient({
      baseUrl: 'https://x.atlassian.net',
      email: 'a@b.co',
      token: 'tok',
    });
    await expect(client.requestDevStatus('/issue/detail', {})).rejects.toBeInstanceOf(
      JiraAuthError,
    );
  });

  it('returns parsed JSON on 200', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: [{ branches: [], pullRequests: [{ id: '42' }] }] }),
    );
    const client = createJiraClient({
      baseUrl: 'https://x.atlassian.net',
      email: 'a@b.co',
      token: 'tok',
    });
    const result = await client.requestDevStatus<{
      detail: Array<{ branches: unknown[]; pullRequests: Array<{ id: string }> }>;
    }>('/issue/detail', {});
    expect(result?.detail[0]?.pullRequests[0]?.id).toBe('42');
  });
});
