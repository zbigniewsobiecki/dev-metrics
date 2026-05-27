import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api/client';
import EmptyState from '../components/EmptyState';
import ErrorCard from '../components/ErrorCard';
import MetricCard, { type MetricCardMeta } from '../components/MetricCard';
import { SkeletonCard, SkeletonTable } from '../components/Skeleton';
import { filtersToQuery, useFilters } from '../state/filters';

interface SprintRow {
  id: number;
  name: string;
  state: string | null;
  startDate: string | null;
  endDate: string | null;
  committed: number;
  completed: number;
  sayDoRatio: number | null;
  scopeChange: { added: number; removed: number; reEstimated: number };
  prereq: { ok: boolean; reason?: string };
}

interface Resp {
  data: {
    sprints: SprintRow[];
    summary: { medianRatio: number | null; n: number };
  };
  meta: Record<string, MetricCardMeta>;
}

function pct(v: number | null): string {
  return v === null ? '—' : `${(v * 100).toFixed(1)}%`;
}

function shortDate(iso: string | null): string {
  return iso ? iso.slice(0, 10) : '—';
}

function ratioClass(v: number | null): string {
  if (v === null) return '';
  if (v >= 0.7) return 'good';
  if (v < 0.6) return 'bad';
  return 'warn';
}

export default function Sprints() {
  const [filters] = useFilters();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['sprints', filters],
    queryFn: () => apiFetch<Resp>('/api/metrics/sprints', filtersToQuery(filters)),
  });

  if (isLoading) {
    return (
      <div className="page">
        <h2>Sprints — Say-Do Ratio</h2>
        <SkeletonCard />
        <SkeletonTable rows={6} columns={6} />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="page">
        <h2>Sprints — Say-Do Ratio</h2>
        <ErrorCard
          message={(error as Error | undefined)?.message ?? 'No data'}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  if (data.data.sprints.length === 0) {
    return (
      <div className="page">
        <h2>Sprints — Say-Do Ratio</h2>
        <EmptyState
          headline="No closed sprints in scope"
          reason="No closed Jira sprints were found whose endDate falls within the active time window. Try expanding the window or picking different Jira projects."
          docsHref="docs/sync.md"
        />
      </div>
    );
  }

  const summaryMeta: MetricCardMeta = {
    ...(data.meta.sayDoRatio ?? {}),
    sampleN: data.data.summary.n,
  };

  return (
    <div className="page">
      <h2>Sprints — Say-Do Ratio</h2>
      <p className="subtle">
        Committed vs delivered per closed sprint. Industry benchmark: ≥70% = healthy planning,
        &lt;60% = poor planning or scope churn. Rows where the Sprint changelog history can't be
        reconstructed render "—" with a hover explanation.
      </p>

      <div className="metric-grid">
        <MetricCard
          title="Median Say-Do Ratio"
          meta={summaryMeta}
          trendMetricId="sprint_say_do_ratio"
          trendUnit="ratio"
        >
          <div className={`big-number ${ratioClass(data.data.summary.medianRatio)}`}>
            {pct(data.data.summary.medianRatio)}
          </div>
          <div className="subtle">
            across {data.data.summary.n} sprint{data.data.summary.n === 1 ? '' : 's'} with Sprint
            changelog history
          </div>
        </MetricCard>
      </div>

      <section className="chart-wrap">
        <h3>Historical sprints</h3>
        <table className="table">
          <thead>
            <tr>
              <th>Sprint</th>
              <th>Start</th>
              <th>End</th>
              <th>Committed</th>
              <th>Completed</th>
              <th>Say-Do</th>
              <th>Scope change (added / removed / re-est.)</th>
            </tr>
          </thead>
          <tbody>
            {data.data.sprints.map((s) => (
              <tr key={s.id}>
                <td>
                  <Link to={`/sprint/${s.id}`}>{s.name}</Link>
                </td>
                <td>{shortDate(s.startDate)}</td>
                <td>{shortDate(s.endDate)}</td>
                <td>{s.prereq.ok ? s.committed : '—'}</td>
                <td>{s.prereq.ok ? s.completed : '—'}</td>
                <td className={ratioClass(s.sayDoRatio)}>
                  {s.prereq.ok ? (
                    pct(s.sayDoRatio)
                  ) : (
                    <abbr title={s.prereq.reason}>—</abbr>
                  )}
                </td>
                <td>
                  {s.prereq.ok
                    ? `+${s.scopeChange.added} / −${s.scopeChange.removed} / ~${s.scopeChange.reEstimated}`
                    : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
