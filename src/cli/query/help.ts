import { getMetric } from '../../metrics/registry.js';

/** Builds a multi-line help string for `dev-metrics get <metric> --help`. */
export function formatMetricHelp(metricId: string): string {
  const m = getMetric(metricId);
  if (!m) {
    return `No such metric: ${metricId}\nRun \`dev-metrics list\` to see every available metric.`;
  }

  const lines: string[] = [
    `Metric: ${m.id} (${m.name})`,
    '',
    `Definition:    ${m.definition}`,
    `Formula:       ${m.formula}`,
    `Unit:          ${m.unit}`,
    `SPACE:         ${m.space.join(', ')}`,
  ];
  if (m.prerequisites.length > 0) {
    lines.push(`Prerequisites: ${m.prerequisites.join(', ')}`);
  } else {
    lines.push('Prerequisites: (none)');
  }
  if (m.chaossId) {
    lines.push(`CHAOSS ID:     ${m.chaossId}`);
  }
  if (m.notes) {
    lines.push(`Proxy notes:   ${m.notes}`);
  }
  lines.push('');
  lines.push('Example:');
  lines.push(`  dev-metrics get ${m.id} --from 30d`);

  return lines.join('\n');
}
