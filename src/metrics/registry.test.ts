import { describe, expect, it } from 'vitest';
import { getMetric, METRICS, type SpaceDimension } from './registry.js';

const CANONICAL_LETTERS: SpaceDimension[] = ['S', 'P', 'A', 'C', 'E'];

describe('metric registry', () => {
  it('registers all v1 + spec-002 metrics', () => {
    const expected = [
      'dora_df',
      'dora_lt',
      'dora_cfr',
      'dora_mttr',
      'pr_cycle_coding',
      'pr_cycle_pickup',
      'pr_cycle_review',
      'pr_cycle_merge',
      'flow_throughput',
      'flow_wip',
      'flow_efficiency',
      'flow_distribution',
      'review_coverage',
      'review_depth_comments',
      'review_depth_reviewers',
      'review_requested_changes_rate',
      'reopen_rate',
      'revert_rate',
      'outlier_pr_size',
      'outlier_pr_age',
      'outlier_ticket_cycle',
      'outlier_ticket_hops',
      'bottleneck_stale_pr',
      'bottleneck_aging_ticket',
      'bottleneck_reviewer_load',
      'hotspot_churn_complexity',
      // spec 002 additions
      'flow_cfd',
      'flow_time_in_status',
      'flow_cycle_time_by_type',
      'ci_pass_rate',
      'ci_duration',
      'ci_flaky_shas',
      'sprint_say_do_ratio',
      'sprint_scope_change',
      'pr_review_iterations',
      'pr_force_push_count',
    ];
    for (const id of expected) {
      expect(METRICS[id], `missing metric ${id}`).toBeDefined();
      expect(METRICS[id]?.id).toBe(id);
    }
  });

  it('every metric has definition, formula, unit, prerequisites', () => {
    for (const m of Object.values(METRICS)) {
      expect(m.definition.length).toBeGreaterThan(0);
      expect(m.formula.length).toBeGreaterThan(0);
      expect(m.unit).toBeDefined();
      expect(Array.isArray(m.prerequisites)).toBe(true);
    }
  });

  it('getMetric returns metadata or undefined', () => {
    expect(getMetric('dora_df')).toBeDefined();
    expect(getMetric('nope')).toBeUndefined();
  });
});

describe('METRICS registry — SPACE dimensions', () => {
  it('every metric meta has a non-empty space dimension array', () => {
    for (const [id, meta] of Object.entries(METRICS)) {
      expect(Array.isArray(meta.space), `${id} missing space[]`).toBe(true);
      expect(meta.space.length, `${id} space[] is empty`).toBeGreaterThanOrEqual(1);
    }
  });

  it('space dimensions use only canonical letters S/P/A/C/E', () => {
    for (const [id, meta] of Object.entries(METRICS)) {
      for (const letter of meta.space) {
        expect(CANONICAL_LETTERS, `${id} has invalid space letter ${letter}`).toContain(letter);
      }
    }
  });

  it('space dimensions are unique within each metric (no duplicates)', () => {
    for (const [id, meta] of Object.entries(METRICS)) {
      const set = new Set(meta.space);
      expect(set.size, `${id} has duplicate SPACE dimensions`).toBe(meta.space.length);
    }
  });
});
