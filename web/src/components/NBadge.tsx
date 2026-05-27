interface Props {
  n: number;
}

const HOVER_TEXT =
  'Sample size — distributional metrics with small N have low confidence at the upper percentiles. ' +
  'See docs/anti-patterns.md "Honest small-sample reporting".';

type Variant = 'red' | 'amber' | 'green';
type Severity = 'bad' | 'warn' | 'good';

function variant(n: number): Variant {
  if (n < 30) return 'red';
  if (n < 100) return 'amber';
  return 'green';
}

const SEVERITY: Record<Variant, Severity> = {
  red: 'bad',
  amber: 'warn',
  green: 'good',
};

/**
 * Sample-size badge — colour-coded pill. Red <30, amber 30–100, green ≥100.
 * The `data-severity` attribute is consumed by MetricCard's accent strip so
 * small-N is visually inescapable at the card chrome level, not just a glyph.
 */
export default function NBadge({ n }: Props) {
  const v = variant(n);
  return (
    <abbr
      data-testid="n-badge"
      data-severity={SEVERITY[v]}
      className={`n-badge n-badge-${v}`}
      title={HOVER_TEXT}
    >
      <span className="num">n = {n}</span>
    </abbr>
  );
}
