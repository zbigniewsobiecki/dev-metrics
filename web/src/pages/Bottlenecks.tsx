import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api/client';
import ErrorCard from '../components/ErrorCard';
import OperationalTriageBanner from '../components/OperationalTriageBanner';
import { SkeletonTable } from '../components/Skeleton';
import { filtersToQuery, useFilters } from '../state/filters';

interface Resp {
  data: {
    stalePrs: Array<{
      id: number;
      number: number;
      repo: string;
      title: string;
      daysIdle: number;
    }>;
    reviewerLoad: Array<{ login: string; openRequests: number }>;
    uiHint: string;
  };
}

export default function Bottlenecks() {
  const [filters] = useFilters();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['bottlenecks', filters],
    queryFn: () => apiFetch<Resp>('/api/metrics/bottlenecks', filtersToQuery(filters)),
  });
  if (isLoading) {
    return (
      <div className="page">
        <h2>Bottlenecks</h2>
        <SkeletonTable rows={5} columns={4} />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="page">
        <h2>Bottlenecks</h2>
        <ErrorCard
          message={(error as Error | undefined)?.message ?? 'No data'}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  return (
    <div className="page">
      <h2>Bottlenecks</h2>

      <section>
        <h3>Stale PRs (no activity &gt; 7 days)</h3>
        <table className="table">
          <thead>
            <tr>
              <th>Repo</th>
              <th>#</th>
              <th>Title</th>
              <th>Days idle</th>
            </tr>
          </thead>
          <tbody>
            {data.data.stalePrs.map((p) => (
              <tr key={p.id}>
                <td>{p.repo}</td>
                <td>
                  <Link to={`/pulls/${p.id}`}>#{p.number}</Link>
                </td>
                <td>{p.title}</td>
                <td>{p.daysIdle.toFixed(1)}</td>
              </tr>
            ))}
            {data.data.stalePrs.length === 0 && (
              <tr>
                <td colSpan={4}>No stale PRs in scope. 🎉</td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section>
        <OperationalTriageBanner />
        <h3>Reviewer load (open review requests per reviewer)</h3>
        <table className="table">
          <thead>
            <tr>
              <th>Reviewer</th>
              <th>Open requests</th>
            </tr>
          </thead>
          <tbody>
            {data.data.reviewerLoad.map((r) => (
              <tr key={r.login}>
                <td>{r.login}</td>
                <td>{r.openRequests}</td>
              </tr>
            ))}
            {data.data.reviewerLoad.length === 0 && (
              <tr>
                <td colSpan={2}>No open review requests.</td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
