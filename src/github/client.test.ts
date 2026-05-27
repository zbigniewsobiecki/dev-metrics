import { describe, expect, it } from 'vitest';
import { createClient, GitHubAuthError } from './client.js';

describe('createClient', () => {
  it('throws GitHubAuthError when token is missing', () => {
    // biome-ignore lint/suspicious/noExplicitAny: deliberately invalid
    expect(() => createClient({ token: '' } as any)).toThrow(GitHubAuthError);
  });

  it('returns an Octokit-like instance with expected surfaces', () => {
    const c = createClient({ token: 'test_token' });
    expect(typeof c.request).toBe('function');
    expect(typeof c.paginate).toBe('function');
    // biome-ignore lint/suspicious/noExplicitAny: we poke internals
    expect(typeof (c as any).rest).toBe('object');
    // biome-ignore lint/suspicious/noExplicitAny: paginate-graphql plugin installs .graphql.paginate
    expect(typeof (c as any).graphql).toBe('function');
  });
});
