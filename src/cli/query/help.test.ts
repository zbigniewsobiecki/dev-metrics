import { describe, expect, it } from 'vitest';
import { formatMetricHelp } from './help.js';

describe('formatMetricHelp', () => {
  it('surfaces definition/formula/prereqs/proxy/SPACE/example for a known metric', () => {
    const out = formatMetricHelp('dora_lt');
    expect(out).toMatch(/Definition/);
    expect(out).toMatch(/Formula/);
    expect(out).toMatch(/Prerequisites/);
    expect(out).toMatch(/SPACE/);
    expect(out).toMatch(/Example/);
    expect(out).toContain('dev-metrics get dora_lt');
  });

  it('returns a "No such metric" message for unknown id plus a pointer to `dev-metrics list`', () => {
    const out = formatMetricHelp('not_a_real_metric');
    expect(out).toMatch(/No such metric/i);
    expect(out).toContain('dev-metrics list');
  });

  it('SPACE section shows the dimension letters for the metric', () => {
    // dora_lt has space: ['E']
    const out = formatMetricHelp('dora_lt');
    expect(out).toMatch(/SPACE[^\n]*E/);
  });
});
