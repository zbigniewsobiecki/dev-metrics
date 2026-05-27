import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { apiFetch } from '../api/client';
import Boxplot, { type Distribution } from '../components/Boxplot';
import EmptyState from '../components/EmptyState';
import ErrorCard from '../components/ErrorCard';
import MetricCard, { type MetricCardMeta } from '../components/MetricCard';
import { SkeletonCard } from '../components/Skeleton';
import { filtersToQuery, useFilters } from '../state/filters';
import { formatDurationLong } from '../util/formatDuration';

interface Resp {
  data: {
    coding: Distribution;
    pickup: Distribution;
    review: Distribution;
    merge: Distribution;
    n: number;
    nullBreakdown: { noCommits: number; noReview: number; noApproval: number };
  };
  meta: Record<string, MetricCardMeta>;
}

interface ForcePushResp {
  data: { dist: Distribution; n: number };
  meta: { forcePush?: MetricCardMeta };
}

export default function PrCycle() {
  const [filters] = useFilters();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['pr-cycle', filters],
    queryFn: () => apiFetch<Resp>('/api/metrics/pr-cycle', filtersToQuery(filters)),
  });
  const { data: fp } = useQuery({
    queryKey: ['force-push', filters],
    queryFn: () => apiFetch<ForcePushResp>('/api/metrics/force-push', filtersToQuery(filters)),
  });
  if (isLoading) {
    return (
      <div className="page">
        <h2>PR Cycle Time Breakdown</h2>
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
        <h2>PR Cycle Time Breakdown</h2>
        <ErrorCard
          message={(error as Error | undefined)?.message ?? 'No data'}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  if (data.data.n === 0) {
    return (
      <div className="page">
        <h2>PR Cycle Time Breakdown</h2>
        <EmptyState
          headline="No merged PRs in scope"
          reason="No PR was merged within the active time window for the selected repositories. Try expanding the window, picking different repositories, or clearing the team filter."
          docsHref="docs/metrics.md#pr-cycle-time-breakdown-linearb--gitprime-canon"
        />
      </div>
    );
  }

  return (
    <div className="page">
      <h2>PR Cycle Time Breakdown</h2>
      <p className="subtle">
        {data.data.n} merged PRs in window (bots excluded unless toggled)
      </p>
      <div className="metric-grid">
        <DurationPhaseCard
          title="Coding"
          meta={data.meta.coding}
          trendMetricId="pr_cycle_coding"
          dist={data.data.coding}
          framing="first commit → PR opened"
          instantHint="typical PR opened at the first commit"
        />
        <DurationPhaseCard
          title="Pickup"
          meta={data.meta.pickup}
          trendMetricId="pr_cycle_pickup"
          dist={data.data.pickup}
          framing="PR opened → first review"
          instantHint="typical PR reviewed the moment it opened"
        />
        <MetricCard
          title="Force-Push Count"
          meta={{
            ...(fp?.meta.forcePush ?? {}),
            sampleN: fp?.data.n,
            definition:
              'Distribution of head_ref_force_pushed timeline events per PR — indicates rebase pain / re-work intensity.',
          }}
          trendMetricId="pr_force_push_count"
          trendUnit="count"
          sampleInlined
        >
          {fp?.data?.dist ? (
            <CountPhaseBody dist={fp.data.dist} framing="force-pushes per PR (typical)" />
          ) : (
            <SkeletonCard />
          )}
        </MetricCard>
        <DurationPhaseCard
          title="Review"
          meta={data.meta.review}
          trendMetricId="pr_cycle_review"
          dist={data.data.review}
          framing="first review → approval"
          instantHint="typical first review was the approval (no change-request rounds)"
        />
        <DurationPhaseCard
          title="Merge"
          meta={data.meta.merge}
          trendMetricId="pr_cycle_merge"
          dist={data.data.merge}
          framing="approval → merge"
          instantHint="typical PR merged immediately after approval"
        />
      </div>
      <p className="subtle">
        PRs without commits recorded: {data.data.nullBreakdown.noCommits} · PRs without any
        non-author review: {data.data.nullBreakdown.noReview} · PRs without an APPROVED review:{' '}
        {data.data.nullBreakdown.noApproval}
      </p>
    </div>
  );
}

interface DurationPhaseCardProps {
  title: string;
  meta?: MetricCardMeta;
  trendMetricId: string;
  dist: Distribution;
  /** Short "X → Y" one-liner describing the phase. */
  framing: string;
  /** One-line explanation shown when p50 rounds to "Instant". */
  instantHint?: string;
}

function DurationPhaseCard({
  title,
  meta,
  trendMetricId,
  dist,
  framing,
  instantHint,
}: DurationPhaseCardProps): ReactNode {
  const p50 = dist.p50 ?? null;
  const isInstant = p50 !== null && p50 < 1;
  return (
    <MetricCard
      title={title}
      meta={meta}
      trendMetricId={trendMetricId}
      trendUnit="seconds"
      sampleInlined
    >
      <div className="hero-number">{formatDurationLong(p50)}</div>
      <div className="hero-unit">{framing}</div>
      {isInstant && instantHint && <div className="hero-hint">{instantHint}</div>}
      <div className="hero-sub">
        half faster · 95% under {formatDurationLong(dist.p95)} ({dist.n} PRs)
      </div>
      <Boxplot dist={dist} unit="seconds" />
    </MetricCard>
  );
}

interface CountPhaseBodyProps {
  dist: Distribution;
  framing: string;
}

function CountPhaseBody({ dist, framing }: CountPhaseBodyProps): ReactNode {
  const p50 = dist.p50 ?? 0;
  const p95 = dist.p95 ?? 0;
  return (
    <>
      <div className="hero-number">{Math.round(p50)}</div>
      <div className="hero-unit">{framing}</div>
      <div className="hero-sub">
        95% had ≤ {Math.round(p95)} ({dist.n} PRs) — high values = friction in the merge path
      </div>
      <Boxplot dist={dist} unit="count" />
    </>
  );
}
