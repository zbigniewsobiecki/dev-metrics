import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { filtersToQuery, useFilters } from '../state/filters.js';
import ErrorCard from './ErrorCard';
import { SkeletonLine } from './Skeleton';

interface ScopeSummary {
  prs: number;
  issues: number;
  workflowRuns: number;
  repos: number;
  jiraProjects: number;
  team?: string;
  from: string;
  to: string;
}
interface SummaryResponse {
  data: ScopeSummary;
}

function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

function shortDate(iso: string): string {
  return iso.slice(0, 10);
}

/*
 * Compact chip row replacing the old one-line scope summary sentence.
 * Each chip is a small pill showing a facet count or the active window.
 * Team chip renders only when a team filter is active.
 *
 * Loading state uses Skeleton chips that match the final layout so there
 * is no cumulative layout shift. Error state uses ErrorCard with a retry
 * that re-invokes the underlying query.
 */
export default function ScopeChipRow() {
  const [filters] = useFilters();
  const baseQuery = filtersToQuery(filters);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['scope-summary', baseQuery],
    queryFn: () => apiFetch<SummaryResponse>('/api/scope-summary', baseQuery),
  });

  if (isLoading) {
    return (
      <div className="scope-chip-row scope-chip-row--loading" data-testid="scope-chip-row">
        <span className="scope-chip">
          <SkeletonLine width={160} height={10} />
        </span>
        <span className="scope-chip">
          <SkeletonLine width={60} height={10} />
        </span>
        <span className="scope-chip">
          <SkeletonLine width={80} height={10} />
        </span>
        <span className="scope-chip">
          <SkeletonLine width={60} height={10} />
        </span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="scope-chip-row" data-testid="scope-chip-row">
        <ErrorCard
          title="Scope unavailable"
          message={(error as Error | undefined)?.message ?? 'Unknown error'}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  const s = data.data;

  return (
    <div className="scope-chip-row" data-testid="scope-chip-row">
      <span className="scope-chip scope-chip--window" data-chip="window">
        <span className="scope-chip__label">window</span>
        <span className="scope-chip__value num">
          {shortDate(s.from)} → {shortDate(s.to)}
        </span>
      </span>
      <span className="scope-chip" data-chip="prs">
        <span className="scope-chip__value num">{plural(s.prs, 'PR', 'PRs')}</span>
      </span>
      <span className="scope-chip" data-chip="issues">
        <span className="scope-chip__value num">{plural(s.issues, 'issue', 'issues')}</span>
      </span>
      <span className="scope-chip" data-chip="workflow-runs">
        <span className="scope-chip__value num">
          {plural(s.workflowRuns, 'workflow run', 'workflow runs')}
        </span>
      </span>
      <span className="scope-chip" data-chip="repos">
        <span className="scope-chip__value num">{plural(s.repos, 'repo', 'repos')}</span>
      </span>
      <span className="scope-chip" data-chip="projects">
        <span className="scope-chip__value num">
          {plural(s.jiraProjects, 'Jira project', 'Jira projects')}
        </span>
      </span>
      {s.team && (
        <span className="scope-chip scope-chip--team" data-chip="team">
          <span className="scope-chip__label">team</span>
          <span className="scope-chip__value">{s.team}</span>
        </span>
      )}
    </div>
  );
}
