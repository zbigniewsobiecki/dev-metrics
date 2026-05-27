import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { jiraFields } from '../db/schema.js';
import type { JiraClient } from './client.js';

interface JiraFieldResponse {
  id: string;
  key?: string;
  name: string;
  custom: boolean;
  schema?: { type?: string; custom?: string };
}

export async function discoverFields(client: JiraClient, db: Db): Promise<JiraFieldResponse[]> {
  const fields = await client.request<JiraFieldResponse[]>('/field');
  for (const f of fields) {
    await db
      .insert(jiraFields)
      .values({
        id: f.id,
        key: f.key ?? null,
        name: f.name,
        custom: f.custom ?? false,
        schemaType: f.schema?.type ?? null,
        schemaCustom: f.schema?.custom ?? null,
        rawJson: JSON.stringify(f),
      })
      .onConflictDoUpdate({
        target: jiraFields.id,
        set: {
          name: f.name,
          custom: f.custom ?? false,
          schemaType: f.schema?.type ?? null,
          schemaCustom: f.schema?.custom ?? null,
          rawJson: JSON.stringify(f),
        },
      });
  }
  return fields;
}

export async function resolveFieldBySchemaCustom(
  db: Db,
  schemaCustom: string,
): Promise<string | null> {
  const rows = await db
    .select({ id: jiraFields.id })
    .from(jiraFields)
    .where(eq(jiraFields.schemaCustom, schemaCustom))
    .limit(1);
  return rows[0]?.id ?? null;
}

export async function resolveFieldByName(db: Db, name: string): Promise<string | null> {
  const rows = await db
    .select({ id: jiraFields.id })
    .from(jiraFields)
    .where(eq(jiraFields.name, name))
    .limit(1);
  return rows[0]?.id ?? null;
}

const STORY_POINTS_CUSTOM = 'com.atlassian.jira.plugin.system.customfieldtypes:float';
const SPRINT_CUSTOM = 'com.pyxis.greenhopper.jira:gh-sprint';

export async function resolveStoryPointsFieldId(db: Db): Promise<string | null> {
  // Prefer the strict-name match (many instances customize labels)
  return (
    (await resolveFieldByName(db, 'Story Points')) ??
    (await resolveFieldByName(db, 'Story point estimate')) ??
    (await resolveFieldBySchemaCustom(db, STORY_POINTS_CUSTOM))
  );
}

export async function resolveSprintFieldId(db: Db): Promise<string | null> {
  return (
    (await resolveFieldBySchemaCustom(db, SPRINT_CUSTOM)) ??
    (await resolveFieldByName(db, 'Sprint'))
  );
}
