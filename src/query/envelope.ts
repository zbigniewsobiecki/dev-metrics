import { getMetric, type SpaceDimension } from '../metrics/registry.js';

export interface MetricEnvelope {
  metric: string;
  definition: string | undefined;
  formula: string | undefined;
  chaossId: string | undefined;
  unit: string | undefined;
  sampleN: number;
  proxy: string | undefined;
  prereq: { ok: boolean; reason?: string; source?: string } | undefined;
  space: SpaceDimension[] | undefined;
}

export function envelopeFor(
  metricId: string,
  sampleN: number,
  proxy?: string,
  prereq?: { ok: boolean; reason?: string; source?: string },
): MetricEnvelope {
  const m = getMetric(metricId);
  return {
    metric: metricId,
    definition: m?.definition,
    formula: m?.formula,
    chaossId: m?.chaossId,
    unit: m?.unit,
    sampleN,
    proxy,
    prereq,
    space: m?.space,
  };
}
