import { describe, expect, it } from 'vitest';
import { envelopeFor } from './envelope.js';

describe('envelopeFor', () => {
  it('populates definition/formula/chaossId/unit/space from the registry for a known id', () => {
    const env = envelopeFor('dora_df', 47);
    expect(env.metric).toBe('dora_df');
    expect(env.sampleN).toBe(47);
    expect(env.proxy).toBeUndefined();
    expect(env.prereq).toBeUndefined();
    expect(env.definition).toBeDefined();
    expect(env.formula).toBeDefined();
    expect(env.unit).toBe('count');
    expect(env.space).toEqual(['P', 'E']);
  });

  it('accepts sampleN=0 without crashing (small-N case)', () => {
    const env = envelopeFor('pr_cycle_pickup', 0);
    expect(env.metric).toBe('pr_cycle_pickup');
    expect(env.sampleN).toBe(0);
  });

  it('returns undefined metadata fields for an unknown metric id', () => {
    const env = envelopeFor('unknown_id', 0);
    expect(env.metric).toBe('unknown_id');
    expect(env.definition).toBeUndefined();
    expect(env.formula).toBeUndefined();
    expect(env.chaossId).toBeUndefined();
    expect(env.unit).toBeUndefined();
    expect(env.space).toBeUndefined();
  });

  it('threads proxy and prereq through unchanged', () => {
    const env = envelopeFor('dora_lt', 47, 'default-branch-merges', {
      ok: true,
      source: 'deployments',
    });
    expect(env.proxy).toBe('default-branch-merges');
    expect(env.prereq).toEqual({ ok: true, source: 'deployments' });
  });

  it('threads prereq without source', () => {
    const env = envelopeFor('flow_efficiency', 0, undefined, {
      ok: false,
      reason: 'No Jira board configured',
    });
    expect(env.prereq).toEqual({ ok: false, reason: 'No Jira board configured' });
    expect(env.proxy).toBeUndefined();
  });
});
