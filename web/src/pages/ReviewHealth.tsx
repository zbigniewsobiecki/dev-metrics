import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import Boxplot, { type Distribution } from '../components/Boxplot';
import EmptyState from '../components/EmptyState';
import ErrorCard from '../components/ErrorCard';
import MetricCard, { type MetricCardMeta } from '../components/MetricCard';
import { SkeletonCard } from '../components/Skeleton';
import { filtersToQuery, useFilters } from '../state/filters';

interface Resp {
  data: {
    coverage: { value: number; reviewed: number; total: number };
    depthComments: Distribution;
    depthReviewers: Distribution;
    requestedChangesRate: { value: number; prs_with_changes: number; total: number };
  };
  meta: Record<string, MetricCardMeta>;
}

interface IterResp {
  data: { dist: Distribution; n: number };
  meta: { iterations?: MetricCardMeta };
}

export default function ReviewHealth() {
  const [filters] = useFilters();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['review-health', filters],
    queryFn: () => apiFetch<Resp>('/api/metrics/review-health', filtersToQuery(filters)),
  });
  const { data: iter } = useQuery({
    queryKey: ['review-iterations', filters],
    queryFn: () =>
      apiFetch<IterResp>('/api/metrics/review-iterations', filtersToQuery(filters)),
  });
  if (isLoading) {
    return (
      <div className="page">
        <h2>Review Health</h2>
        <div className="metric-grid">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="page">
        <h2>Review Health</h2>
        <ErrorCard
          message={(error as Error | undefined)?.message ?? 'No data'}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  if (data.data.coverage.total === 0) {
    return (
      <div className="page">
        <h2>Review Health</h2>
        <EmptyState
          headline="No merged PRs in scope"
          reason="Review-health metrics require merged PRs in the active window. Try expanding the time window or clearing repo filters."
          docsHref="docs/metrics.md#review-health"
        />
      </div>
    );
  }

  return (
    <div className="page">
      <h2>Review Health</h2>
      <p className="subtle">
        Coverage and depth are rendered together. Coverage alone can be gamed with rubber-stamp
        reviews; depth alone encourages nit-picking. Paired, they give a defensible picture.
      </p>
      <div className="metric-grid">
        <MetricCard title="Review Coverage" meta={data.meta.coverage}>
          <div className="big-number">{(data.data.coverage.value * 100).toFixed(1)}%</div>
          <div className="subtle">
            {data.data.coverage.reviewed} of {data.data.coverage.total} PRs had ≥1 non-author review
          </div>
        </MetricCard>
        <MetricCard title="Requested Changes Rate" meta={data.meta.requestedChanges}>
          <div className="big-number">
            {(data.data.requestedChangesRate.value * 100).toFixed(1)}%
          </div>
          <div className="subtle">
            {data.data.requestedChangesRate.prs_with_changes} of{' '}
            {data.data.requestedChangesRate.total}
          </div>
        </MetricCard>
        <MetricCard
          title="Comments per PR"
          meta={data.meta.depthComments}
          trendMetricId="pr_review_iterations"
          trendUnit="count"
        >
          <Boxplot dist={data.data.depthComments} unit="count" />
        </MetricCard>
        <MetricCard title="Distinct Reviewers per PR" meta={data.meta.depthReviewers}>
          <Boxplot dist={data.data.depthReviewers} unit="count" />
        </MetricCard>
        <MetricCard
          title="Review Iterations"
          meta={{
            ...(iter?.meta.iterations ?? {}),
            sampleN: iter?.data.n,
          }}
          trendMetricId="pr_review_iterations"
          trendUnit="count"
        >
          {iter ? (
            <>
              <Boxplot dist={iter.data.dist} unit="count" />
              <p className="subtle">
                CHANGES_REQUESTED → resubmission cycles per merged PR. Direct, observable form of
                LinearB's "PR Maturity".
              </p>
            </>
          ) : (
            <SkeletonCard />
          )}
        </MetricCard>
      </div>
    </div>
  );
}
