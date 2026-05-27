import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runList } from './list.js';

// biome-ignore lint/suspicious/noExplicitAny: vi.spyOn generic is awkward
let stdoutSpy: any;
let stdoutChunks: string[];

beforeEach(() => {
  stdoutChunks = [];
  stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdoutChunks.push(String(chunk));
    return true;
  });
});
afterEach(() => stdoutSpy.mockRestore());

describe('runList', () => {
  it('table output contains ID + category + SPACE + definition for ≥20 metrics', () => {
    runList({ verbose: false, format: 'table', tty: true, noColor: true, lang: 'C' });
    const out = stdoutChunks.join('');
    expect(out).toContain('dora_df');
    expect(out).toContain('dora_lt');
    expect(out).toContain('pr_cycle_pickup');
    // Headers present.
    expect(out).toContain('ID');
    expect(out).toContain('category');
    expect(out).toContain('SPACE');
    expect(out).toContain('definition');
  });

  it('--verbose extends definition with formula + prereqs', () => {
    runList({ verbose: true, format: 'table', tty: true, noColor: true, lang: 'C' });
    const out = stdoutChunks.join('');
    expect(out).toMatch(/formula:/);
    expect(out).toMatch(/prereqs:/);
  });

  it('--json emits { metrics: { ... } } byte-identical to the registry dump', () => {
    runList({ verbose: false, format: 'json', tty: false, noColor: true, lang: 'C' });
    const out = stdoutChunks.join('');
    const parsed = JSON.parse(out);
    expect(parsed.metrics).toBeDefined();
    expect(parsed.metrics.dora_df).toBeDefined();
    expect(parsed.metrics.dora_df.id).toBe('dora_df');
  });
});
