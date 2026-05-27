import type { Distribution } from '../components/Boxplot';
import { formatDurationLong } from '../util/formatDuration';

/*
 * StageTimeBar — a compact board-ordered horizontal bar chart answering
 * "where does work spend most time?" at a glance. One row per Jira board
 * column, sorted by `ordinal`. Bar length and distribution strip both live
 * on a SHARED x-domain (0 → max of all stages' p95) so rows are visually
 * comparable: a short stage looks genuinely short, a long stage long.
 *
 * Aggregate view first; drill-down via the distribution strip below each
 * bar. No more standalone per-column grid.
 */

export type StatusCategory = 'new' | 'indeterminate' | 'done' | 'mixed' | null;

export type StageRole = 'active-work' | 'gate' | 'backlog' | 'terminal' | 'unknown';
export type RoleSource = 'config' | 'auto' | 'fallback';

export interface StageTimeBarRow {
  ordinal: number;
  column: string;
  dist: Distribution;
  n: number;
  /** Aggregated Jira statusCategory — `'done'` means terminal. */
  statusCategory?: StatusCategory;
  /** How many dwell samples were still open at scope.to (age-of-WIP, not closed). */
  openIntervals?: number;
  /**
   * Flow role — drives visual treatment + which bottleneck marker (if any)
   * this row is eligible for. Backend fills this from config + status-category
   * fallback; if missing, we fall back locally to the statusCategory hint.
   */
  role?: StageRole;
  roleSource?: RoleSource;
  rationale?: string;
}

const LOW_N_THRESHOLD = 30;

function effectiveRole(r: StageTimeBarRow): StageRole {
  if (r.role) return r.role;
  // Legacy callers that pass statusCategory without role — best-effort.
  if (r.statusCategory === 'done') return 'terminal';
  if (r.statusCategory === 'new') return 'backlog';
  if (r.statusCategory === 'indeterminate') return 'active-work';
  return 'unknown';
}

interface Props {
  perColumn: StageTimeBarRow[];
}

const BAR_HEIGHT = 20;
const DIST_HEIGHT = 18;
const LABEL_WIDTH = 160;
const VALUE_WIDTH = 180;

export function StageTimeBar({ perColumn }: Props) {
  const rows = [...perColumn].sort((a, b) => a.ordinal - b.ordinal);
  const withSamples = rows.filter((r) => r.n > 0 && r.dist.p50 !== null);

  // Shared domain across all rows — use p95 rather than absolute max so a
  // single extreme outlier doesn't crush every other stage against the axis.
  // Fall back to max when p95 is missing. Guard against zero for div-by-zero.
  const domainMax = withSamples.reduce((m, r) => {
    const top = r.dist.p95 ?? r.dist.max ?? 0;
    return Math.max(m, top);
  }, 0);

  // Active-work rows compete for the primary "bottleneck" marker; gate rows
  // have their own "worst gate" marker. Terminal / backlog / unknown rows are
  // ignored by both so "time since shipping" can't hijack the headline.
  const largestBy = (candidates: StageTimeBarRow[]) =>
    candidates.reduce<StageTimeBarRow | null>((top, r) => {
      if (!top) return r;
      return (r.dist.p50 ?? 0) > (top.dist.p50 ?? 0) ? r : top;
    }, null);
  const activeRows = withSamples.filter((r) => effectiveRole(r) === 'active-work');
  const gateRows = withSamples.filter((r) => effectiveRole(r) === 'gate');
  const topActive = largestBy(activeRows);
  const topGate = largestBy(gateRows);

  // Nudge users to declare roles when any row is a low-confidence fallback.
  const hasFallback = rows.some((r) => r.roleSource === 'fallback');

  return (
    <div className="stage-time-bar">
      {hasFallback && (
        <div
          data-testid="stage-time-configure-nudge"
          className="stage-time-bar__nudge"
        >
          Some column roles were inferred from Jira categories. Declare explicit roles in{' '}
          <code>dev-metrics.config.yaml → flow.columnRoles</code> to distinguish active work from
          gate queues.
        </div>
      )}
      <RulerRow domainMax={domainMax} labelWidth={LABEL_WIDTH} valueWidth={VALUE_WIDTH} />
      {rows.map((r) => {
        const role = effectiveRole(r);
        const isActiveBottleneck = topActive === r;
        const isGateBottleneck = topGate === r;
        const hasSamples = r.n > 0 && r.dist.p50 !== null;
        const isTerminal = role === 'terminal';
        const isBacklog = role === 'backlog';
        const isGate = role === 'gate';
        const isUnknown = role === 'unknown';
        const isLowN = r.n > 0 && r.n < LOW_N_THRESHOLD;
        return (
          <div
            key={`${r.ordinal}-${r.column}`}
            data-testid="stage-row"
            data-column={r.column}
            data-role={role}
            data-role-source={r.roleSource ?? 'fallback'}
            data-bottleneck-active={isActiveBottleneck ? 'true' : 'false'}
            data-bottleneck-gate={isGateBottleneck ? 'true' : 'false'}
            data-terminal={isTerminal ? 'true' : 'false'}
            data-low-n={isLowN ? 'true' : 'false'}
            className={[
              'stage-time-bar__row',
              isActiveBottleneck ? 'is-bottleneck-active' : '',
              isGateBottleneck ? 'is-bottleneck-gate' : '',
              isTerminal ? 'is-terminal' : '',
              isBacklog ? 'is-backlog' : '',
              isGate ? 'is-gate' : '',
              isUnknown ? 'is-unknown' : '',
              hasSamples ? '' : 'is-empty',
              isLowN ? 'is-low-n' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            title={r.rationale}
          >
            <div
              className="stage-time-bar__primary"
              style={{
                display: 'grid',
                gridTemplateColumns: `${LABEL_WIDTH}px 1fr ${VALUE_WIDTH}px`,
                alignItems: 'center',
                gap: 12,
                padding: '8px 0 0',
              }}
            >
              <div className="stage-time-bar__label" title={r.column}>
                {r.column}
                {isTerminal && <span className="stage-time-bar__tag">done</span>}
                {isBacklog && <span className="stage-time-bar__tag">backlog</span>}
                {isGate && <span className="stage-time-bar__tag stage-time-bar__tag--gate">gate</span>}
                {isUnknown && <span className="stage-time-bar__tag stage-time-bar__tag--unknown">?</span>}
              </div>
              <div
                className="stage-time-bar__track"
                style={{ position: 'relative', height: BAR_HEIGHT }}
              >
                {hasSamples && (
                  <div
                    className="stage-time-bar__bar"
                    style={{
                      width: `${Math.min(100, ((r.dist.p50 ?? 0) / (domainMax || 1)) * 100)}%`,
                      height: BAR_HEIGHT,
                      background: isTerminal || isBacklog
                        ? undefined // CSS stripe pattern for terminal + backlog
                        : isActiveBottleneck
                          ? 'var(--color-brand)'
                          : isGateBottleneck
                            ? 'var(--color-warn)'
                            : isGate
                              ? 'var(--color-warn)'
                              : 'var(--color-text-muted)',
                      opacity:
                        isTerminal || isBacklog
                          ? 0.5
                          : isActiveBottleneck
                            ? 1
                            : isGateBottleneck
                              ? 0.95
                              : isGate
                                ? 0.55
                                : 0.35,
                      borderRadius: 3,
                    }}
                    aria-label={`${r.column}: ${formatDurationLong(r.dist.p50)}`}
                  />
                )}
              </div>
              <div className="stage-time-bar__value">
                {hasSamples ? (
                  <>
                    <div className="stage-time-bar__value-main">
                      {formatDurationLong(r.dist.p50)}
                    </div>
                    <div className="stage-time-bar__value-sub">
                      p95 {formatDurationLong(r.dist.p95)} · n={r.n}
                      {r.openIntervals && r.openIntervals > 0
                        ? ` · ${r.openIntervals} still in column`
                        : ''}
                    </div>
                  </>
                ) : (
                  <div className="stage-time-bar__value-sub">no samples</div>
                )}
              </div>
            </div>
            {hasSamples && (
              <div
                className="stage-time-bar__distribution-wrap"
                style={{
                  display: 'grid',
                  gridTemplateColumns: `${LABEL_WIDTH}px 1fr ${VALUE_WIDTH}px`,
                  gap: 12,
                  padding: '2px 0 10px',
                }}
              >
                <div />
                <DistributionStrip dist={r.dist} domainMax={domainMax} />
                <div />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Compact inline distribution strip. Shares its x-domain with sibling rows
 * (passed in via `domainMax`) so strips are directly comparable across
 * stages. Renders as a single-line SVG: whisker min→max, brand box p75→p95,
 * emphasised ticks at p50 and p85. No value labels — the numbers live in
 * the right-hand value column.
 */
function DistributionStrip({ dist, domainMax }: { dist: Distribution; domainMax: number }) {
  const VIEWBOX_WIDTH = 400;
  const VIEWBOX_HEIGHT = DIST_HEIGHT;
  const PAD = 2;
  const innerWidth = VIEWBOX_WIDTH - 2 * PAD;
  const axisY = VIEWBOX_HEIGHT / 2;
  const domain = Math.max(1, domainMax);
  const xFor = (v: number | null): number => {
    if (v === null) return PAD;
    // Clamp so outliers > domain are pinned to the right edge rather than overflowing.
    const t = Math.max(0, Math.min(1, v / domain));
    return PAD + t * innerWidth;
  };

  const min = dist.min ?? 0;
  const p50 = dist.p50 ?? 0;
  const p75 = dist.p75 ?? p50;
  const p85 = dist.p85 ?? p75;
  const p95 = dist.p95 ?? p85;
  const max = dist.max ?? p95;

  return (
    <div
      className="stage-time-bar__distribution"
      data-testid="stage-distribution"
      data-domain-max={String(domainMax)}
    >
      <svg
        viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`}
        preserveAspectRatio="none"
        width="100%"
        height={VIEWBOX_HEIGHT}
        role="img"
        aria-label="distribution"
      >
        {/* Whisker: min → max */}
        <line
          x1={xFor(min)}
          x2={xFor(max)}
          y1={axisY}
          y2={axisY}
          stroke="var(--color-text-muted)"
          strokeWidth={1}
          opacity={0.6}
        />
        {/* Box: p75 → p95 */}
        <rect
          x={xFor(p75)}
          y={axisY - 5}
          width={Math.max(1, xFor(p95) - xFor(p75))}
          height={10}
          fill="var(--color-brand)"
          fillOpacity={0.28}
        />
        {/* P85 tick (medium) */}
        <line
          x1={xFor(p85)}
          x2={xFor(p85)}
          y1={axisY - 6}
          y2={axisY + 6}
          stroke="var(--color-brand)"
          strokeWidth={1.5}
          opacity={0.7}
        />
        {/* P50 tick (primary) */}
        <line
          x1={xFor(p50)}
          x2={xFor(p50)}
          y1={axisY - 8}
          y2={axisY + 8}
          stroke="var(--color-brand)"
          strokeWidth={2.5}
        />
      </svg>
    </div>
  );
}

interface RulerProps {
  domainMax: number;
  labelWidth: number;
  valueWidth: number;
}

/**
 * Thin tick ruler drawn once above the first stage row so readers can
 * interpret bar lengths as real durations rather than a vibes check.
 * Three ticks: 0, domainMax/2, domainMax — labelled with formatDurationLong.
 */
function RulerRow({ domainMax, labelWidth, valueWidth }: RulerProps) {
  if (domainMax <= 0) return null;
  const ticks = [0, domainMax / 2, domainMax];
  return (
    <div
      data-testid="stage-time-ruler"
      className="stage-time-bar__ruler"
      style={{
        display: 'grid',
        gridTemplateColumns: `${labelWidth}px 1fr ${valueWidth}px`,
        gap: 12,
        padding: '2px 0 6px',
      }}
    >
      <div />
      <div className="stage-time-bar__ruler-track" style={{ position: 'relative', height: 14 }}>
        {ticks.map((t, i) => (
          <span
            key={t}
            data-testid="stage-time-ruler-tick"
            className="stage-time-bar__ruler-tick"
            style={{
              position: 'absolute',
              left: `${(t / domainMax) * 100}%`,
              transform:
                i === 0 ? 'translateX(0)' : i === ticks.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)',
            }}
          >
            {formatDurationLong(t)}
          </span>
        ))}
      </div>
      <div />
    </div>
  );
}
