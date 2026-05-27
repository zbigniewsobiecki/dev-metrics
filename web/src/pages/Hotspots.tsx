import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import ErrorCard from '../components/ErrorCard';
import { SkeletonTable } from '../components/Skeleton';
import { filtersToQuery, useFilters } from '../state/filters';

interface Resp {
  data: Array<{ repo: string; path: string; churn: number; score: number }>;
}

export default function Hotspots() {
  const [filters] = useFilters();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['hotspots', filters],
    queryFn: () => apiFetch<Resp>('/api/metrics/hotspots', filtersToQuery(filters)),
  });
  if (isLoading) {
    return (
      <div className="page">
        <h2>Hotspots (churn × complexity proxy)</h2>
        <SkeletonTable rows={8} columns={4} />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="page">
        <h2>Hotspots (churn × complexity proxy)</h2>
        <ErrorCard
          message={(error as Error | undefined)?.message ?? 'No data'}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  return (
    <div className="page">
      <h2>Hotspots (churn × complexity proxy)</h2>
      <p className="subtle">
        v1 ranks repos; per-file breakdown requires opt-in per-commit file-stats ingestion (deferred
        to v2 — rate-limit cost).
      </p>
      <table className="table">
        <thead>
          <tr>
            <th>Repo</th>
            <th>Path</th>
            <th>Churn</th>
            <th>Score</th>
          </tr>
        </thead>
        <tbody>
          {data.data.map((h, i) => (
            <tr key={`${h.repo}-${h.path}-${i}`}>
              <td>{h.repo}</td>
              <td>{h.path}</td>
              <td>{h.churn}</td>
              <td>{h.score.toFixed(0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
