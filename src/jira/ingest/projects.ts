import type { Db } from '../../db/client.js';
import { jiraProjectComponents, jiraProjects, jiraProjectVersions } from '../../db/schema.js';
import type { JiraClient } from '../client.js';

interface JiraProjectResp {
  id: string;
  key: string;
  name: string;
  projectTypeKey?: string;
  simplified?: boolean;
  style?: string;
  lead?: { accountId?: string };
  versions?: Array<{
    id: string;
    name: string;
    released?: boolean;
    releaseDate?: string;
    archived?: boolean;
  }>;
  components?: Array<{ id: string; name: string; lead?: { accountId?: string } }>;
}

export async function ingestProject(
  client: JiraClient,
  db: Db,
  key: string,
): Promise<{ projectId: string }> {
  const p = await client.request<JiraProjectResp>(`/project/${encodeURIComponent(key)}`, {
    query: { expand: 'description,lead,url,projectKeys' },
  });

  await db
    .insert(jiraProjects)
    .values({
      id: p.id,
      key: p.key,
      name: p.name,
      projectTypeKey: p.projectTypeKey ?? null,
      simplified: p.simplified ?? false,
      style: p.style ?? null,
      leadAccountId: p.lead?.accountId ?? null,
      rawJson: JSON.stringify(p),
    })
    .onConflictDoUpdate({
      target: jiraProjects.id,
      set: {
        name: p.name,
        projectTypeKey: p.projectTypeKey ?? null,
        simplified: p.simplified ?? false,
        style: p.style ?? null,
        leadAccountId: p.lead?.accountId ?? null,
        rawJson: JSON.stringify(p),
      },
    });

  // Versions
  const versions = await client.request<
    Array<{
      id: string;
      name: string;
      released?: boolean;
      releaseDate?: string;
      archived?: boolean;
    }>
  >(`/project/${encodeURIComponent(key)}/versions`);
  for (const v of versions) {
    await db
      .insert(jiraProjectVersions)
      .values({
        id: v.id,
        projectId: p.id,
        name: v.name,
        released: v.released ?? false,
        releaseDate: v.releaseDate ?? null,
        archived: v.archived ?? false,
        rawJson: JSON.stringify(v),
      })
      .onConflictDoUpdate({
        target: jiraProjectVersions.id,
        set: {
          name: v.name,
          released: v.released ?? false,
          releaseDate: v.releaseDate ?? null,
          archived: v.archived ?? false,
          rawJson: JSON.stringify(v),
        },
      });
  }

  // Components
  const components = await client.request<
    Array<{ id: string; name: string; lead?: { accountId?: string } }>
  >(`/project/${encodeURIComponent(key)}/components`);
  for (const c of components) {
    await db
      .insert(jiraProjectComponents)
      .values({
        id: c.id,
        projectId: p.id,
        name: c.name,
        leadAccountId: c.lead?.accountId ?? null,
        rawJson: JSON.stringify(c),
      })
      .onConflictDoUpdate({
        target: jiraProjectComponents.id,
        set: {
          name: c.name,
          leadAccountId: c.lead?.accountId ?? null,
          rawJson: JSON.stringify(c),
        },
      });
  }

  return { projectId: p.id };
}
