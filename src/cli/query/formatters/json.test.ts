import { describe, expect, it } from 'vitest';
import { formatJson } from './json.js';

describe('formatJson', () => {
  it('returns JSON.stringify(envelope, null, 2)', () => {
    const env = { data: { a: 1 }, meta: { m: 2 } };
    expect(formatJson(env)).toBe(JSON.stringify(env, null, 2));
  });

  it('is byte-identical to JSON.stringify for a runDora-style envelope', () => {
    const doraEnv = {
      data: { aggregate: { df: { totalDeploys: 3 } }, perRepo: [] },
      meta: {
        df: { metric: 'dora_df', sampleN: 3, space: ['P', 'E'] },
        lt: { metric: 'dora_lt', sampleN: 3, space: ['E'] },
      },
    };
    expect(formatJson(doraEnv)).toBe(JSON.stringify(doraEnv, null, 2));
  });
});
