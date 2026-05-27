import EmptyState from '../components/EmptyState';

export default function NotSynced() {
  return (
    <div className="full-page not-synced">
      <EmptyState
        headline="No data yet"
        reason="The local SQLite database has not been synced. Run the sync CLI with your repos and Jira projects, then refresh this page."
        docsHref="docs/sync.md"
      />
      <pre className="mono">
        {`pnpm dev-metrics sync \\
  --from 2025-01-01 \\
  --repos owner/repo1,owner/repo2 \\
  --jira-projects ABC,XYZ`}
      </pre>
    </div>
  );
}
