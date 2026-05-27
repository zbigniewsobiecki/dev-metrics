import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import ErrorCard from '../components/ErrorCard';
import MetricCard, { type MetricCardMeta } from '../components/MetricCard';
import { SkeletonCard } from '../components/Skeleton';
import { filtersToQuery, useFilters } from '../state/filters';

interface Resp {
  data: {
    reopenRate: { value: number | null; reopened: number; total: number };
    revertRate: { value: number | null; reverts: number; total: number };
  };
  meta: Record<string, MetricCardMeta>;
}

export default function Quality() {
  const [filters] = useFilters();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['quality', filters],
    queryFn: () => apiFetch<Resp>('/api/metrics/quality', filtersToQuery(filters)),
  });
  if (isLoading) {
    return (
      <div className="page">
        <h2>Quality Indicators</h2>
        <div className="metric-grid">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="page">
        <h2>Quality Indicators</h2>
        <ErrorCard
          message={(error as Error | undefined)?.message ?? 'No data'}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  return (
    <div className="page">
      <h2>Quality Indicators</h2>
      <div className="metric-grid">
        <MetricCard title="Issue Reopen Rate" meta={data.meta.reopenRate}>
          <div className="big-number">
            {data.data.reopenRate.value !== null
              ? `${(data.data.reopenRate.value * 100).toFixed(1)}%`
              : '—'}
          </div>
          <div className="subtle">
            {data.data.reopenRate.reopened} reopen transitions / {data.data.reopenRate.total} closed
          </div>
        </MetricCard>
        <MetricCard title="Revert Rate" meta={data.meta.revertRate}>
          <div className="big-number">
            {data.data.revertRate.value !== null
              ? `${(data.data.revertRate.value * 100).toFixed(1)}%`
              : '—'}
          </div>
          <div className="subtle">
            {data.data.revertRate.reverts} reverts / {data.data.revertRate.total} merged
          </div>
        </MetricCard>
      </div>
    </div>
  );
}
