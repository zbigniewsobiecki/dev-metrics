import type { Db } from '../../db/client.js';
import { ghRepositories } from '../../db/schema.js';
import type { GitHubOctokit } from '../client.js';
import { upsertUser } from './users.js';

export interface RepoRef {
  owner: string;
  repo: string;
}

export async function ingestRepository(
  client: GitHubOctokit,
  db: Db,
  ref: RepoRef,
): Promise<{ repoId: number; fullName: string; defaultBranch: string }> {
  const { data } = await client.request('GET /repos/{owner}/{repo}', {
    owner: ref.owner,
    repo: ref.repo,
  });
  await upsertUser(db, data.owner);
  await db
    .insert(ghRepositories)
    .values({
      id: data.id,
      fullName: data.full_name,
      ownerLogin: data.owner.login,
      defaultBranch: data.default_branch ?? 'main',
      private: data.private ?? false,
      archived: data.archived ?? false,
      pushedAt: data.pushed_at ?? null,
      rawJson: JSON.stringify(data),
    })
    .onConflictDoUpdate({
      target: ghRepositories.id,
      set: {
        fullName: data.full_name,
        ownerLogin: data.owner.login,
        defaultBranch: data.default_branch ?? 'main',
        private: data.private ?? false,
        archived: data.archived ?? false,
        pushedAt: data.pushed_at ?? null,
        rawJson: JSON.stringify(data),
      },
    });
  return {
    repoId: data.id,
    fullName: data.full_name,
    defaultBranch: data.default_branch ?? 'main',
  };
}
