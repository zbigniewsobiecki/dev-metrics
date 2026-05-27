import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api/client';
import Boxplot, { type Distribution } from '../components/Boxplot';
import EmptyState from '../components/EmptyState';
import ErrorCard from '../components/ErrorCard';
import MetricCard, { type MetricCardMeta } from '../components/MetricCard';
import { SkeletonCard, SkeletonTable } from '../components/Skeleton';
import { filtersToQuery, useFilters } from '../state/filters';
import { formatDurationLong } from '../util/formatDuration';
import { formatRate, windowDurationDays } from '../util/formatRate';

interface DoraResp {
  data: {
    perRepo: Array<{
      repo: string;
      source: string;
      df: { totalDeploys: number };
      lt: Distribution;
      cfr: { value: number | null; failures: number; total: number };
      mttr: Distribution;
      prereq: { ok: boolean; reason?: string };
    }>;
    aggregate: {
      df: { totalDeploys: number };
      lt: Distribution;
      cfr: { value: number | null; failures: number; total: number };
      mttr: Distribution;
    };
  };
  meta: { df: MetricCardMeta; lt: MetricCardMeta; cfr: MetricCardMeta; mttr: MetricCardMeta };
}

export default function Overview() {
  const [filters] = useFilters();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['dora', filters],
    queryFn: () => apiFetch<DoraResp>('/api/metrics/dora', filtersToQuery(filters)),
  });

  if (isLoading) {
    return (
      <div className="page">
        <h2>DORA Four Keys</h2>
        <div className="metric-grid">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
        <h3>Per repository</h3>
        <SkeletonTable rows={3} columns={6} />
      </div>
    );
  }
  if (error) {
    return (
      <div className="page">
        <h2>DORA Four Keys</h2>
        <ErrorCard message={(error as Error).message} onRetry={() => refetch()} />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="page">
        <h2>DORA Four Keys</h2>
        <ErrorCard message="No data returned." onRetry={() => refetch()} />
      </div>
    );
  }

  const { aggregate } = data.data;
  const noDeploys = aggregate.df.totalDeploys === 0;

  if (noDeploys) {
    return (
      <div className="page">
        <h2>DORA Four Keys</h2>
        <EmptyState
          headline="No deploy events in scope"
          reason="No GitHub Deployments API events, default-branch merges, or release tags were found in the active window. Check the deploy strategy in dev-metrics.config.yaml or expand the time window."
          docsHref="docs/metrics.md#dora-four-keys"
        />
      </div>
    );
  }

  const fromIso = filtersToQuery(filters).from as string;
  const toIso = filtersToQuery(filters).to as string;
  const df = formatRate(aggregate.df.totalDeploys, fromIso, toIso, {
    singular: 'deploy',
    plural: 'deploys',
  });
  const windowDays = windowDurationDays(fromIso, toIso);
  const ltP50 = formatDurationLong(aggregate.lt.p50);
  const ltP95 = formatDurationLong(aggregate.lt.p95);
  const cfrPct = aggregate.cfr.value !== null ? aggregate.cfr.value * 100 : null;
  const cfrFormatted =
    cfrPct === null ? '—' : Number.isInteger(cfrPct) ? `${cfrPct}%` : `${cfrPct.toFixed(1)}%`;
  const mttrHasSamples = aggregate.mttr.n > 0;

  return (
    <div className="page">
      <h2>DORA Four Keys</h2>
      <div className="metric-grid">
        <MetricCard title="Deployment Frequency" meta={data.meta.df} sampleInlined>
          {df.rateValue ? (
            <>
              <div className="hero-number">{df.rateValue}</div>
              <div className="hero-unit">{df.rateUnit}</div>
            </>
          ) : (
            <div className="hero-number">{aggregate.df.totalDeploys}</div>
          )}
          <div className="hero-sub">{df.absolute}</div>
        </MetricCard>

        <MetricCard
          title="Lead Time for Changes"
          meta={data.meta.lt}
          trendMetricId="dora_lt"
          trendUnit="seconds"
          sampleInlined
        >
          <div className="hero-number">{ltP50}</div>
          <div className="hero-unit">typical first commit → production</div>
          <div className="hero-sub">
            half faster · 95% under {ltP95} ({aggregate.lt.n} PRs in {windowDays} days)
          </div>
          <Boxplot dist={aggregate.lt} unit="seconds" />
        </MetricCard>

        <MetricCard title="Change Failure Rate" meta={data.meta.cfr} sampleInlined>
          <div className="hero-number">{cfrFormatted}</div>
          <div className="hero-unit">of deploys failed</div>
          <div className="hero-sub">
            {aggregate.cfr.failures} {aggregate.cfr.failures === 1 ? 'failure' : 'failures'} in{' '}
            {aggregate.cfr.total} {aggregate.cfr.total === 1 ? 'deploy' : 'deploys'}
          </div>
        </MetricCard>

        <MetricCard
          title="Mean Time to Restore"
          meta={data.meta.mttr}
          trendMetricId="dora_mttr"
          trendUnit="seconds"
          sampleInlined
        >
          {mttrHasSamples ? (
            <>
              <div className="hero-number">{formatDurationLong(aggregate.mttr.p50)}</div>
              <div className="hero-unit">typical failure → recovery</div>
              <div className="hero-sub">
                95% under {formatDurationLong(aggregate.mttr.p95)} ({aggregate.mttr.n} incidents)
              </div>
              <Boxplot dist={aggregate.mttr} unit="seconds" />
            </>
          ) : (
            <>
              <div className="hero-number">No incidents</div>
              <div className="hero-unit">in this window</div>
            </>
          )}
        </MetricCard>
      </div>

      <h3>Per repository</h3>
      <table className="table">
        <thead>
          <tr>
            <th>Repo</th>
            <th>Deploy signal</th>
            <th>DF</th>
            <th>LT (P85)</th>
            <th>CFR</th>
            <th>MTTR (P85)</th>
          </tr>
        </thead>
        <tbody>
          {data.data.perRepo.map((r) => (
            <tr key={r.repo}>
              <td>
                <Link
                  to={`/pr-cycle?repos=${encodeURIComponent(r.repo)}`}
                  title={`Drill into PR Cycle for ${r.repo}`}
                >
                  {r.repo}
                </Link>
              </td>
              <td>
                <span className="tag proxy">{r.source}</span>
              </td>
              <td>{r.df.totalDeploys}</td>
              <td>{fmtSeconds(r.lt.p85)}</td>
              <td>{r.cfr.value !== null ? `${(r.cfr.value * 100).toFixed(1)}%` : '—'}</td>
              <td>{fmtSeconds(r.mttr.p85)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function fmtSeconds(s: number | null): string {
  if (s === null) return '—';
  if (s < 3600) return `${(s / 60).toFixed(0)}m`;
  if (s < 86400) return `${(s / 3600).toFixed(1)}h`;
  return `${(s / 86400).toFixed(1)}d`;
}
