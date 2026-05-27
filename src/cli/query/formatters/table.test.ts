import { describe, expect, it, vi } from 'vitest';
import { formatTable, type TableEnvelope, type TableOpts } from './table.js';

const plainOpts = (stderrSink?: (line: string) => void): TableOpts => ({
  color: false,
  unicode: false,
  stderrSink: stderrSink ?? ((): void => {}),
});

describe('formatTable', () => {
  it('renders a one-line distribution row with n-badge + pretty durations', () => {
    const env: TableEnvelope = {
      shape: 'distribution',
      rows: [
        {
          metric: 'pr_cycle_pickup',
          n: 47,
          min: 60,
          p50: 600,
          p85: 2100,
          p95: 4800,
          max: 7200,
          unit: 'seconds',
        },
      ],
    };
    const out = formatTable(env, plainOpts());
    expect(out).toContain('pr_cycle_pickup');
    expect(out).toContain('n=47');
    expect(out).toContain('1m'); // min=60s formatted
    expect(out).toContain('10m'); // p50=600s formatted
    expect(out).toContain('35m'); // p85=2100s formatted
    expect(out).toContain('1h20m'); // p95=4800s formatted
    expect(out).toContain('2h'); // max=7200s formatted
  });

  it('renders multi-row DORA table with 4 sub-metrics', () => {
    const env: TableEnvelope = {
      shape: 'dora',
      rows: [
        { metric: 'dora_df', value: 3, unit: 'count', n: 3, space: 'P·E' },
        { metric: 'dora_lt', value: 36000, unit: 'seconds', n: 3, space: 'E' },
        { metric: 'dora_cfr', value: 0.15, unit: 'ratio', n: 3, space: 'P·E' },
        { metric: 'dora_mttr', value: 7200, unit: 'seconds', n: 3, space: 'P·E' },
      ],
    };
    const out = formatTable(env, plainOpts());
    expect(out).toContain('dora_df');
    expect(out).toContain('dora_lt');
    expect(out).toContain('dora_cfr');
    expect(out).toContain('dora_mttr');
  });

  it('renders a 4-column metric catalog list', () => {
    const env: TableEnvelope = {
      shape: 'list',
      rows: [
        {
          id: 'dora_df',
          category: 'dora',
          space: 'P·E',
          definition: 'Deploy frequency per interval',
        },
        {
          id: 'dora_lt',
          category: 'dora',
          space: 'E',
          definition: 'Lead time from commit to deploy',
        },
      ],
    };
    const out = formatTable(env, plainOpts());
    expect(out).toContain('dora_df');
    expect(out).toContain('dora_lt');
    expect(out).toContain('Deploy frequency per interval');
  });

  it('renders trend rows with weekStart and value', () => {
    const env: TableEnvelope = {
      shape: 'trend',
      rows: [
        { weekStart: '2026-01-01T00:00:00.000Z', value: 100 },
        { weekStart: '2026-01-08T00:00:00.000Z', value: 120 },
      ],
    };
    const out = formatTable(env, plainOpts());
    expect(out).toContain('2026-01-01');
    expect(out).toContain('100');
    expect(out).toContain('120');
  });

  it('with unicode:false + color:false contains no ANSI or Unicode badges', () => {
    const env: TableEnvelope = {
      shape: 'distribution',
      rows: [
        {
          metric: 'pr_cycle_pickup',
          n: 5,
          min: 60,
          p50: 120,
          p85: 300,
          p95: 600,
          max: 900,
          unit: 'seconds',
        },
      ],
    };
    const out = formatTable(env, plainOpts());
    // No ANSI escape codes.
    const ansiRe = new RegExp(`${String.fromCharCode(27)}\\[`);
    expect(out).not.toMatch(ansiRe);
    // ASCII fallback triggered for n=5 (red band).
    expect(out).toContain('!!');
    expect(out).not.toContain('🔴');
  });

  it('renders keyValue pairs (drill-through shape) two-column', () => {
    const env: TableEnvelope = {
      shape: 'keyValue',
      rows: [
        { key: 'title', value: 'fix: broken login' },
        { key: 'author', value: 'alice' },
        { key: 'reviews', value: '3' },
      ],
    };
    const out = formatTable(env, plainOpts());
    expect(out).toContain('title');
    expect(out).toContain('fix: broken login');
    expect(out).toContain('author');
    expect(out).toContain('alice');
    expect(out).toContain('reviews');
    expect(out).toContain('3');
  });

  it('writes prereq reason to stderrSink, keeping stdout clean', () => {
    const env: TableEnvelope = {
      shape: 'distribution',
      rows: [
        {
          metric: 'flow_efficiency',
          n: 0,
          min: null,
          p50: null,
          p85: null,
          p95: null,
          max: null,
          unit: 'ratio',
          prereq: { ok: false, reason: 'No waiting states configured' },
        },
      ],
    };
    const stderrSink = vi.fn();
    const out = formatTable(env, plainOpts(stderrSink));
    expect(out).not.toContain('No waiting states configured');
    expect(stderrSink).toHaveBeenCalledOnce();
    expect(stderrSink).toHaveBeenCalledWith(
      expect.stringContaining('No waiting states configured'),
    );
  });
});
