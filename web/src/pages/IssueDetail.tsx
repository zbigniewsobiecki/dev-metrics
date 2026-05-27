import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { apiFetch } from '../api/client';
import ErrorCard from '../components/ErrorCard';
import { SkeletonLine, SkeletonTable } from '../components/Skeleton';

interface Resp {
  issue: {
    id: string;
    key: string;
    issuetype: string | null;
    statusName: string | null;
    statusCategoryKey: string | null;
    created: string;
    updated: string;
    resolutiondate: string | null;
  };
  changelog: Array<{ id: string; created: string; authorAccountId: string | null; itemsJson: string }>;
}

interface ChangelogItem {
  field?: string;
  fromString?: string;
  toString?: string;
}

export default function IssueDetail() {
  const { key } = useParams<{ key: string }>();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['issue', key],
    queryFn: () => apiFetch<Resp>(`/api/issues/${key}`),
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
        <h2>Issue</h2>
        <ErrorCard
          title="Not found"
          message={(error as Error | undefined)?.message ?? 'Issue not found.'}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  return (
    <div className="page">
      <h2>
        {data.issue.key} — {data.issue.issuetype ?? '(type)'} · {data.issue.statusName ?? ''}
      </h2>
      <p>
        <strong>Created:</strong> {data.issue.created} · <strong>Updated:</strong>{' '}
        {data.issue.updated} · <strong>Resolved:</strong> {data.issue.resolutiondate ?? '—'}
      </p>
      <h3>Changelog ({data.changelog.length} entries)</h3>
      <ul>
        {data.changelog
          .sort((a, b) => (a.created < b.created ? -1 : 1))
          .map((c) => {
            let items: ChangelogItem[] = [];
            try {
              items = JSON.parse(c.itemsJson) as ChangelogItem[];
            } catch {
              // malformed — skip
            }
            return (
              <li key={c.id}>
                <strong>{c.created}</strong>{' '}
                {items.map((it, i) => (
                  <span key={i} className="changelog-item">
                    <code>{it.field}</code>: {it.fromString ?? '—'} → {it.toString ?? '—'}{' '}
                  </span>
                ))}
              </li>
            );
          })}
      </ul>
    </div>
  );
}
