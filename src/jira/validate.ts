import type { JiraClient } from './client.js';

export interface JiraValidationResult {
  accountId: string;
  displayName: string;
  emailAddress?: string;
}

export async function validateJiraCredentials(client: JiraClient): Promise<JiraValidationResult> {
  const me = await client.request<{
    accountId: string;
    displayName: string;
    emailAddress?: string;
  }>('/myself');
  return {
    accountId: me.accountId,
    displayName: me.displayName,
    emailAddress: me.emailAddress,
  };
}
