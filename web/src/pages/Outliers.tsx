import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api/client';
import ErrorCard from '../components/ErrorCard';
import { SkeletonTable } from '../components/Skeleton';
import { filtersToQuery, useFilters } from '../state/filters';

interface OutliersResp {
  data: {
    prSize: Array<{ id: number; number: number; repo: string; title: string; metric: number }>;
    prAge: Array<{ id: number; number: number; repo: string; title: string; metric: number }>;
    ticketCycle: Array<{ id: string; key: string; project: string; metric: number }>;
    ticketHops: Array<{ id: string; key: string; project: string; metric: number }>;
  };
}

export default function Outliers() {
  const [filters] = useFilters();
  const [tab, setTab] = useState<'prSize' | 'prAge' | 'ticketCycle' | 'ticketHops'>('prSize');
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['outliers', filters],
    queryFn: () => apiFetch<OutliersResp>('/api/metrics/outliers', filtersToQuery(filters)),
  });
  if (isLoading) {
    return (
      <div className="page">
        <h2>Outliers (cohort &gt; P95)</h2>
        <SkeletonTable rows={8} columns={4} />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="page">
        <h2>Outliers (cohort &gt; P95)</h2>
        <ErrorCard
          message={(error as Error | undefined)?.message ?? 'No data'}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  return (
    <div className="page">
      <h2>Outliers (cohort &gt; P95)</h2>
      <div className="tabs">
        <button className={tab === 'prSize' ? 'active' : ''} onClick={() => setTab('prSize')}>
          PR size ({data.data.prSize.length})
        </button>
        <button className={tab === 'prAge' ? 'active' : ''} onClick={() => setTab('prAge')}>
          PR age ({data.data.prAge.length})
        </button>
        <button
          className={tab === 'ticketCycle' ? 'active' : ''}
          onClick={() => setTab('ticketCycle')}
        >
          Ticket cycle ({data.data.ticketCycle.length})
        </button>
        <button
          className={tab === 'ticketHops' ? 'active' : ''}
          onClick={() => setTab('ticketHops')}
        >
          Ticket hops ({data.data.ticketHops.length})
        </button>
      </div>
      {tab === 'prSize' && (
        <table className="table">
          <thead>
            <tr>
              <th>Repo</th>
              <th>#</th>
              <th>Title</th>
              <th>Lines changed</th>
            </tr>
          </thead>
          <tbody>
            {data.data.prSize.map((p) => (
              <tr key={p.id}>
                <td>{p.repo}</td>
                <td>
                  <Link to={`/pulls/${p.id}`}>#{p.number}</Link>
                </td>
                <td>{p.title}</td>
                <td>{p.metric.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {tab === 'prAge' && (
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
            {data.data.prAge.map((p) => (
              <tr key={p.id}>
                <td>{p.repo}</td>
                <td>
                  <Link to={`/pulls/${p.id}`}>#{p.number}</Link>
                </td>
                <td>{p.title}</td>
                <td>{p.metric.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {tab === 'ticketCycle' && (
        <table className="table">
          <thead>
            <tr>
              <th>Project</th>
              <th>Key</th>
              <th>Cycle (days)</th>
            </tr>
          </thead>
          <tbody>
            {data.data.ticketCycle.map((t) => (
              <tr key={t.id}>
                <td>{t.project}</td>
                <td>
                  <Link to={`/issues/${t.key}`}>{t.key}</Link>
                </td>
                <td>{t.metric.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {tab === 'ticketHops' && (
        <table className="table">
          <thead>
            <tr>
              <th>Project</th>
              <th>Key</th>
              <th>Status transitions</th>
            </tr>
          </thead>
          <tbody>
            {data.data.ticketHops.map((t) => (
              <tr key={t.id}>
                <td>{t.project}</td>
                <td>
                  <Link to={`/issues/${t.key}`}>{t.key}</Link>
                </td>
                <td>{t.metric}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
