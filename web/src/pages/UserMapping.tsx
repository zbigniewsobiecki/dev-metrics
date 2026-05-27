import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, apiPatch } from '../api/client';
import ErrorCard from '../components/ErrorCard';
import { SkeletonTable } from '../components/Skeleton';

interface Resp {
  mapping: Array<{
    githubUserId: number;
    jiraAccountId: string | null;
    confidence: string | null;
    verified: boolean;
  }>;
  githubUsers: Array<{ id: number; login: string; email: string | null; type: string | null }>;
}

export default function UserMapping() {
  const queryClient = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['user-mapping'],
    queryFn: () => apiFetch<Resp>('/api/user-mapping'),
  });
  const verifyMut = useMutation({
    mutationFn: (ghUserId: number) => apiPatch(`/api/user-mapping/${ghUserId}`, { verified: true }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['user-mapping'] }),
  });

  if (isLoading) {
    return (
      <div className="page">
        <h2>User Identity (GitHub ↔ Jira)</h2>
        <SkeletonTable rows={8} columns={4} />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="page">
        <h2>User Identity (GitHub ↔ Jira)</h2>
        <ErrorCard
          message={(error as Error | undefined)?.message ?? 'No data'}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  const mapByGhId = new Map(data.mapping.map((m) => [m.githubUserId, m]));

  return (
    <div className="page">
      <h2>User Identity (GitHub ↔ Jira)</h2>
      <p className="subtle">
        Auto-matched on lowercased email. Click "Verify" to confirm a match. Email-unmatched users
        require manual entry (v2 UI).
      </p>
      <table className="table">
        <thead>
          <tr>
            <th>GitHub login</th>
            <th>Email</th>
            <th>Jira accountId</th>
            <th>Confidence</th>
            <th>Verified</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {data.githubUsers
            .filter((u) => u.type !== 'Bot')
            .map((u) => {
              const m = mapByGhId.get(u.id);
              return (
                <tr key={u.id}>
                  <td>{u.login}</td>
                  <td>{u.email ?? '—'}</td>
                  <td>
                    <code>{m?.jiraAccountId ?? '—'}</code>
                  </td>
                  <td>{m?.confidence ?? '—'}</td>
                  <td>{m?.verified ? '✓' : ''}</td>
                  <td>
                    {m?.jiraAccountId && !m.verified && (
                      <button type="button" onClick={() => verifyMut.mutate(u.id)}>
                        Verify
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
        </tbody>
      </table>
    </div>
  );
}
