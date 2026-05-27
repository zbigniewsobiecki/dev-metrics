import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

export interface Filters {
  from: string;
  to: string;
  repos?: string[];
  jiraProjects?: string[];
  team?: string | null;
  includeBots: boolean;
  businessHours: boolean;
}

function defaultFrom(): string {
  const d = new Date();
  d.setDate(d.getDate() - 28);
  return d.toISOString().slice(0, 10);
}

function defaultTo(): string {
  return new Date().toISOString().slice(0, 10);
}

export function useFilters(): [Filters, (next: Partial<Filters>) => void] {
  const [params, setParams] = useSearchParams();
  const filters: Filters = useMemo(
    () => ({
      from: params.get('from') ?? defaultFrom(),
      to: params.get('to') ?? defaultTo(),
      repos: params.get('repos')?.split(',').filter(Boolean),
      jiraProjects: params.get('jiraProjects')?.split(',').filter(Boolean),
      team: params.get('team'),
      includeBots: params.get('includeBots') === 'true',
      businessHours: params.get('businessHours') !== 'false',
    }),
    [params],
  );

  function update(next: Partial<Filters>): void {
    const merged = { ...filters, ...next };
    const qs: Record<string, string> = {};
    qs.from = merged.from;
    qs.to = merged.to;
    if (merged.repos?.length) qs.repos = merged.repos.join(',');
    if (merged.jiraProjects?.length) qs.jiraProjects = merged.jiraProjects.join(',');
    if (merged.team) qs.team = merged.team;
    if (merged.includeBots) qs.includeBots = 'true';
    if (!merged.businessHours) qs.businessHours = 'false';
    setParams(qs, { replace: true });
  }

  return [filters, update];
}

export function filtersToQuery(f: Filters): Record<string, string | boolean | undefined> {
  return {
    from: `${f.from}T00:00:00Z`,
    to: `${f.to}T23:59:59Z`,
    repos: f.repos?.join(','),
    jiraProjects: f.jiraProjects?.join(','),
    team: f.team ?? undefined,
    includeBots: f.includeBots,
    businessHours: f.businessHours,
  };
}

/*
 * Date preset helpers for the FilterBar's DateRangePicker. Each returns a
 * `{ from, to }` pair in ISO day format (YYYY-MM-DD) suitable for passing
 * to `update(...)` on the returned filter setter.
 */
function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}
function rangeDaysAgo(days: number): { from: string; to: string } {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - days);
  return { from: isoDay(from), to: isoDay(to) };
}
export function last7Days(): { from: string; to: string } {
  return rangeDaysAgo(7);
}
export function last30Days(): { from: string; to: string } {
  return rangeDaysAgo(30);
}
export function last90Days(): { from: string; to: string } {
  return rangeDaysAgo(90);
}
