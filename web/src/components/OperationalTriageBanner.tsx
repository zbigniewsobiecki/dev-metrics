export default function OperationalTriageBanner() {
  return (
    <div className="operational-triage-banner">
      <strong>Operational triage — not performance data.</strong> These counts are meant to help you
      unblock work <em>right now</em>. They are not, and must not be used for, engineer performance
      evaluation. See <code>docs/anti-patterns.md</code>.
    </div>
  );
}
