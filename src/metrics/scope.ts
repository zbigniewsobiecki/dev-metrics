export interface MetricScope {
  from: string; // ISO8601
  to: string; // ISO8601
  repos?: string[]; // owner/repo
  jiraProjects?: string[];
  team?: string | null;
  includeBots?: boolean;
  businessHours?: boolean;
  /** Optional Jira board id — used by CFD and time-in-status. */
  boardId?: number;
}

export interface MetricMetaEnvelope {
  metric: string;
  definition: string;
  formula: string;
  chaossId?: string;
  unit: string;
  sampleN: number;
  proxy?: string;
  prereq?: { ok: boolean; reason?: string; source?: string };
}
