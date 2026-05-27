import type { MetricScope } from '../../metrics/scope.js';
import { parseRelativeDate } from './date-dsl.js';

/** What commander's option parser hands back. All optional; all explicit. */
export interface CliFilterOpts {
  from?: string;
  to?: string;
  repos?: string;
  jiraProjects?: string;
  team?: string;
  includeBots?: boolean;
  businessHours?: boolean;
  boardId?: number;
}

export interface EnvSource {
  DEV_METRICS_FROM?: string;
  DEV_METRICS_TO?: string;
  DEV_METRICS_REPOS?: string;
  DEV_METRICS_JIRA_PROJECTS?: string;
  DEV_METRICS_TEAM?: string;
  DEV_METRICS_INCLUDE_BOTS?: string;
  DEV_METRICS_BUSINESS_HOURS?: string;
  DEV_METRICS_BOARD_ID?: string;
}

/** Precedence: explicit flag > env var > default. */
export function parseCliFilters(opts: CliFilterOpts, env: EnvSource): MetricScope {
  const rawFrom = opts.from ?? env.DEV_METRICS_FROM ?? '30d';
  const rawTo = opts.to ?? env.DEV_METRICS_TO;
  const from = parseRelativeDate(rawFrom);
  const to = rawTo ? parseRelativeDate(rawTo) : new Date().toISOString();

  const reposSrc = opts.repos ?? env.DEV_METRICS_REPOS;
  const repos = reposSrc ? splitCsv(reposSrc) : undefined;

  const jiraSrc = opts.jiraProjects ?? env.DEV_METRICS_JIRA_PROJECTS;
  const jiraProjects = jiraSrc ? splitCsv(jiraSrc) : undefined;

  const team = opts.team ?? env.DEV_METRICS_TEAM;

  const includeBots = opts.includeBots ?? coerceBool(env.DEV_METRICS_INCLUDE_BOTS);
  const businessHours = opts.businessHours ?? coerceBool(env.DEV_METRICS_BUSINESS_HOURS);
  const boardId = opts.boardId ?? coerceNumber(env.DEV_METRICS_BOARD_ID);

  return {
    from,
    to,
    repos,
    jiraProjects,
    team,
    includeBots,
    businessHours,
    boardId,
  };
}

function splitCsv(s: string): string[] {
  return s.split(',').filter(Boolean);
}

function coerceBool(s: string | undefined): boolean | undefined {
  if (s === undefined) return undefined;
  return s === 'true';
}

function coerceNumber(s: string | undefined): number | undefined {
  if (s === undefined) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}
