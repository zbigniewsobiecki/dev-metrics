import { describe, expect, it } from 'vitest';
import { InMemoryCredentialStore } from './keyring.js';

describe('InMemoryCredentialStore', () => {
  it('round-trips a secret', async () => {
    const store = new InMemoryCredentialStore();
    await store.store('github', 'token', 'gh_abc123');
    expect(await store.retrieve('github', 'token')).toBe('gh_abc123');
  });

  it('returns null when key is absent', async () => {
    const store = new InMemoryCredentialStore();
    expect(await store.retrieve('jira', 'missing')).toBeNull();
  });

  it('deletes a stored secret', async () => {
    const store = new InMemoryCredentialStore();
    await store.store('jira', 'token', 'x');
    await store.delete('jira', 'token');
    expect(await store.retrieve('jira', 'token')).toBeNull();
  });

  it('scopes keys by account so collisions are avoided', async () => {
    const store = new InMemoryCredentialStore();
    await store.store('github', 'token', 'gh');
    await store.store('jira', 'token', 'jr');
    expect(await store.retrieve('github', 'token')).toBe('gh');
    expect(await store.retrieve('jira', 'token')).toBe('jr');
  });
});
