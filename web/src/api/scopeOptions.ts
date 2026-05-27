import { useQuery } from '@tanstack/react-query';
import { apiFetch } from './client';

/*
 * Client hook for the `/api/scope/options` endpoint. Feeds the FilterBar
 * multi-select popovers with the full ingested set of repos + Jira project
 * keys. Cached via react-query; stable across the session since the set of
 * ingested scope options rarely changes mid-page.
 */

export interface ScopeOptions {
  repos: string[];
  jiraProjects: string[];
}

interface ScopeOptionsResponse {
  data: ScopeOptions;
}

export function useScopeOptions(): ScopeOptions & { isLoading: boolean } {
  const { data, isLoading } = useQuery({
    queryKey: ['scope-options'],
    queryFn: () => apiFetch<ScopeOptionsResponse>('/api/scope/options'),
    staleTime: 5 * 60_000,
  });
  return {
    repos: data?.data.repos ?? [],
    jiraProjects: data?.data.jiraProjects ?? [],
    isLoading,
  };
}
