import type { ReactNode } from 'react';
import NBadge from './NBadge.js';
import PrereqWarning from './PrereqWarning.js';
import SpaceBadge, { type SpaceDimension } from './SpaceBadge.js';
import TrendSparkline from './TrendSparkline.js';

export interface MetricCardMeta {
  metric?: string;
  definition?: string;
  formula?: string;
  chaossId?: string;
  unit?: string;
  sampleN?: number;
  proxy?: string;
  prereq?: { ok: boolean; reason?: string; source?: string };
  /** SPACE dimensions this metric serves (Forsgren et al., ACM Queue 2021). */
  space?: SpaceDimension[];
}

interface Props {
  title: string;
  meta?: MetricCardMeta;
  children: ReactNode;
  /** When supplied, renders an inline trend sparkline beside the title. */
  trendMetricId?: string;
  trendPercentile?: 'p50' | 'p75' | 'p85' | 'p95';
  trendUnit?: 'seconds' | 'count' | 'ratio' | 'percent' | 'score';
  /**
   * When true, suppress the NBadge and the n-based severity accent. Use when
   * the sample count is already communicated by the body (e.g. "17 deploys in
   * 28 days") and severity-by-n doesn't apply (rate/count metrics).
   */
  sampleInlined?: boolean;
}

function severityForN(n: number): 'bad' | 'warn' | 'good' {
  if (n < 30) return 'bad';
  if (n < 100) return 'warn';
  return 'good';
}

export default function MetricCard({
  title,
  meta,
  children,
  trendMetricId,
  trendPercentile = 'p50',
  trendUnit = 'count',
  sampleInlined = false,
}: Props) {
  const prereqFailed = meta?.prereq && meta.prereq.ok === false;
  const severity =
    !sampleInlined && typeof meta?.sampleN === 'number' ? severityForN(meta.sampleN) : undefined;
  return (
    <section
      className="metric-card"
      data-severity={severity}
      title={meta?.definition}
    >
      <header>
        <h3>{title}</h3>
        {trendMetricId && (
          <TrendSparkline metricId={trendMetricId} percentile={trendPercentile} unit={trendUnit} />
        )}
        <div className="meta-tags">
          {meta?.space && meta.space.length > 0 && <SpaceBadge dimensions={meta.space} />}
          {meta?.chaossId && <span className="tag chaoss">CHAOSS: {meta.chaossId}</span>}
          {meta?.proxy && <span className="tag proxy">proxy: {meta.proxy}</span>}
          {meta?.formula && (
            <span
              className="tag formula-tooltip"
              data-testid="formula-tooltip"
              title={meta.formula}
              tabIndex={0}
              role="note"
              aria-label={`Formula: ${meta.formula}`}
            >
              ƒ
            </span>
          )}
          {!sampleInlined && typeof meta?.sampleN === 'number' && <NBadge n={meta.sampleN} />}
        </div>
      </header>
      {prereqFailed ? (
        <PrereqWarning
          reason={meta?.prereq?.reason ?? 'prerequisites not met'}
          source={meta?.prereq?.source}
        />
      ) : (
        <div className="metric-body">{children}</div>
      )}
      {meta?.definition && <p className="definition">{meta.definition}</p>}
    </section>
  );
}
