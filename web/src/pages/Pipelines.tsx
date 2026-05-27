import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import Boxplot, { type Distribution } from '../components/Boxplot';
import EmptyState from '../components/EmptyState';
import ErrorCard from '../components/ErrorCard';
import MetricCard, { type MetricCardMeta } from '../components/MetricCard';
import { SkeletonCard, SkeletonTable } from '../components/Skeleton';
import { filtersToQuery, useFilters } from '../state/filters';

interface Resp {
  data: {
    counts: { success: number; failure: number; cancelled: number; other: number; total: number };
    passRate: number | null;
    duration: Distribution;
    flakyShas: Array<{ sha: string; repo: string; conclusions: string[]; runIds: number[] }>;
    n: number;
    prereq: { ok: boolean; reason?: string };
  };
  meta: Record<string, MetricCardMeta>;
}

function pct(v: number | null): string {
  return v === null ? '—' : `${(v * 100).toFixed(1)}%`;
}

export default function Pipelines() {
  const [filters] = useFilters();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['pipelines', filters],
    queryFn: () => apiFetch<Resp>('/api/metrics/pipelines', filtersToQuery(filters)),
  });

  if (isLoading) {
    return (
      <div className="page">
        <h2>Pipelines — CI Health</h2>
        <div className="metric-grid">
          <SkeletonCard />
          <SkeletonCard />
        </div>
        <SkeletonTable rows={4} columns={5} />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="page">
        <h2>Pipelines — CI Health</h2>
        <ErrorCard
          message={(error as Error | undefined)?.message ?? 'No data'}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  if (data.data.counts.total === 0) {
    return (
      <div className="page">
        <h2>Pipelines — CI Health</h2>
        <EmptyState
          headline="No workflow runs in scope"
          reason="No GitHub Actions workflow runs were found in the active window for the selected repositories. Expand the time window, check repo filters, or confirm the repo has Actions enabled and has been synced."
          docsHref="docs/sync.md"
        />
      </div>
    );
  }

  const { counts, passRate, duration, flakyShas } = data.data;

  return (
    <div className="page">
      <h2>Pipelines — CI Health</h2>
      <p className="subtle">
        Workflow-run health for GitHub Actions. Separate from DORA deploy frequency — a CI failure
        isn't a failed deploy unless it lands on the default branch.
      </p>

      <div className="metric-grid">
        <MetricCard
          title="CI Pass Rate"
          meta={data.meta.passRate}
          trendMetricId="ci_pass_rate"
          trendUnit="ratio"
        >
          <div className="big-number">{pct(passRate)}</div>
          <div className="subtle">
            {counts.success} success · {counts.failure} failure · {counts.cancelled} cancelled
            {counts.other > 0 && ` · ${counts.other} other`}
          </div>
        </MetricCard>

        <MetricCard title="CI Duration" meta={data.meta.duration}>
          <Boxplot dist={duration} unit="seconds" />
        </MetricCard>
      </div>

      <section className="chart-wrap">
        <h3>
          Flaky SHAs ({flakyShas.length}){' '}
          <span className="subtle">— same commit produced both success and failure across attempts</span>
        </h3>
        {flakyShas.length === 0 ? (
          <p className="subtle">No flaky SHAs detected in scope.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Repo</th>
                <th>SHA</th>
                <th>Conclusions</th>
                <th>Runs</th>
                <th>Inspect</th>
              </tr>
            </thead>
            <tbody>
              {flakyShas.map((f) => (
                <tr key={f.sha}>
                  <td>{f.repo}</td>
                  <td>
                    <code>{f.sha.slice(0, 10)}</code>
                  </td>
                  <td>{f.conclusions.join(' / ')}</td>
                  <td>{f.runIds.length}</td>
                  <td>
                    <a
                      href={`https://github.com/${f.repo}/commit/${f.sha}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      github →
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
