import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { apiFetch } from '../api/client';
import ErrorCard from '../components/ErrorCard';
import { SkeletonLine, SkeletonTable } from '../components/Skeleton';

interface Resp {
  pr: { id: number; number: number; title: string; state: string; createdAt: string; mergedAt: string | null; additions: number | null; deletions: number | null };
  reviews: Array<{ id: number; state: string; submittedAt: string | null; body: string | null }>;
  timeline: Array<{ event: string; createdAt: string | null; commitSha: string | null }>;
  commits: Array<{ sha: string; ordinal: number }>;
}

export default function PullRequestDetail() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['pr', id],
    queryFn: () => apiFetch<Resp>(`/api/pulls/${id}`),
  });
  if (isLoading) {
    return (
      <div className="page">
        <h2>
          <SkeletonLine width="40%" height={20} />
        </h2>
        <SkeletonTable rows={4} columns={2} />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="page">
        <h2>Pull request</h2>
        <ErrorCard
          title="Not found"
          message={(error as Error | undefined)?.message ?? 'PR not found.'}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  return (
    <div className="page">
      <h2>
        PR #{data.pr.number} — {data.pr.title}
      </h2>
      <p>
        <strong>State:</strong> {data.pr.state} ·{' '}
        <strong>Created:</strong> {data.pr.createdAt} ·{' '}
        <strong>Merged:</strong> {data.pr.mergedAt ?? '—'} ·{' '}
        <strong>Size:</strong> {(data.pr.additions ?? 0) + (data.pr.deletions ?? 0)} lines
      </p>
      <h3>Reviews ({data.reviews.length})</h3>
      <ul>
        {data.reviews.map((r) => (
          <li key={r.id}>
            <strong>{r.state}</strong> @ {r.submittedAt ?? 'pending'}
          </li>
        ))}
      </ul>
      <h3>Timeline ({data.timeline.length} events)</h3>
      <ul>
        {data.timeline
          .filter((e) => e.createdAt)
          .sort((a, b) => (a.createdAt! < b.createdAt! ? -1 : 1))
          .map((e, i) => (
            <li key={`${e.event}-${i}`}>
              <span className="event-label">{e.event}</span> {e.createdAt}{' '}
              {e.commitSha && <code>{e.commitSha.slice(0, 7)}</code>}
            </li>
          ))}
      </ul>
      <h3>Commits ({data.commits.length})</h3>
      <ul>
        {data.commits.map((c) => (
          <li key={c.sha}>
            <code>{c.sha.slice(0, 7)}</code>
          </li>
        ))}
      </ul>
    </div>
  );
}
