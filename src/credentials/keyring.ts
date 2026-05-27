import { Entry } from '@napi-rs/keyring';

export type CredentialAccount = 'github' | 'jira';

const SERVICE = 'dev-metrics';

function makeKey(account: CredentialAccount, key: string): string {
  return `${account}:${key}`;
}

export interface CredentialStore {
  store(account: CredentialAccount, key: string, value: string): Promise<void>;
  retrieve(account: CredentialAccount, key: string): Promise<string | null>;
  delete(account: CredentialAccount, key: string): Promise<void>;
}

export class KeyringCredentialStore implements CredentialStore {
  async store(account: CredentialAccount, key: string, value: string): Promise<void> {
    const entry = new Entry(SERVICE, makeKey(account, key));
    entry.setPassword(value);
  }

  async retrieve(account: CredentialAccount, key: string): Promise<string | null> {
    try {
      const entry = new Entry(SERVICE, makeKey(account, key));
      return entry.getPassword() ?? null;
    } catch {
      return null;
    }
  }

  async delete(account: CredentialAccount, key: string): Promise<void> {
    try {
      const entry = new Entry(SERVICE, makeKey(account, key));
      entry.deletePassword();
    } catch {
      // swallow — deletion of a nonexistent credential is a no-op
    }
  }
}

export class InMemoryCredentialStore implements CredentialStore {
  private readonly data = new Map<string, string>();

  async store(account: CredentialAccount, key: string, value: string): Promise<void> {
    this.data.set(makeKey(account, key), value);
  }

  async retrieve(account: CredentialAccount, key: string): Promise<string | null> {
    return this.data.get(makeKey(account, key)) ?? null;
  }

  async delete(account: CredentialAccount, key: string): Promise<void> {
    this.data.delete(makeKey(account, key));
  }
}

export function createCredentialStore(): CredentialStore {
  if (process.env.DEV_METRICS_CREDENTIAL_BACKEND === 'memory') {
    return new InMemoryCredentialStore();
  }
  return new KeyringCredentialStore();
}
