import { describe, expect, it } from 'vitest';
import { formatCsv } from './csv.js';

describe('formatCsv', () => {
  it('emits header + one data row for a distribution envelope', () => {
    const env = {
      shape: 'distribution' as const,
      rows: [
        {
          metric: 'pr_cycle_pickup',
          n: 47,
          min: 60,
          p50: 600,
          p85: 2100,
          p95: 4800,
          max: 7200,
        },
      ],
    };
    expect(formatCsv(env)).toBe(
      'metric,n,min,p50,p85,p95,max\npr_cycle_pickup,47,60,600,2100,4800,7200',
    );
  });

  it('emits weekStart,value header for trend envelope', () => {
    const env = {
      shape: 'trend' as const,
      rows: [
        { weekStart: '2026-01-01T00:00:00.000Z', value: 100 },
        { weekStart: '2026-01-08T00:00:00.000Z', value: 120 },
      ],
    };
    expect(formatCsv(env)).toBe(
      'weekStart,value\n2026-01-01T00:00:00.000Z,100\n2026-01-08T00:00:00.000Z,120',
    );
  });

  it('escapes commas and quotes in the list shape per RFC 4180', () => {
    const env = {
      shape: 'list' as const,
      rows: [
        { id: 'dora_df', category: 'dora', space: 'P·E', definition: 'Count per interval' },
        { id: 'flow_e', category: 'flow', space: 'E', definition: 'waiting, per "cycle"' },
      ],
    };
    const out = formatCsv(env);
    expect(out).toContain('id,category,space,definition');
    expect(out).toContain('dora_df,dora,P·E,Count per interval');
    // Comma + quote both trigger quoting; inner quotes get doubled.
    expect(out).toContain('flow_e,flow,E,"waiting, per ""cycle"""');
  });

  it('empty rows produces header-only output', () => {
    const env = { shape: 'list' as const, rows: [] };
    expect(formatCsv(env)).toBe('id,category,space,definition');
  });
});
