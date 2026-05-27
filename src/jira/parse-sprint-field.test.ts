import { describe, expect, it } from 'vitest';
import { parseSprintField } from './parse-sprint-field.js';

describe('parseSprintField', () => {
  it('parses modern object shape', () => {
    const v = [{ id: 5, name: 'Sprint 1', state: 'active' }];
    expect(parseSprintField(v)).toEqual([{ id: 5, name: 'Sprint 1', state: 'active' }]);
  });

  it('parses legacy toString shape', () => {
    const v = [
      'com.atlassian.greenhopper.service.sprint.Sprint@abcdef[id=7,rgb=...,state=CLOSED,name=Sprint 3,startDate=...]',
    ];
    const out = parseSprintField(v);
    expect(out[0]?.id).toBe(7);
    expect(out[0]?.name).toBe('Sprint 3');
    expect(out[0]?.state).toBe('closed');
  });

  it('handles mixed arrays', () => {
    const v = [
      { id: 1, name: 'A' },
      'com.atlassian.greenhopper.service.sprint.Sprint@x[id=2,name=B,state=ACTIVE]',
    ];
    expect(parseSprintField(v)).toHaveLength(2);
  });

  it('returns empty array for null/undefined/bad input', () => {
    expect(parseSprintField(null)).toEqual([]);
    expect(parseSprintField(undefined)).toEqual([]);
    expect(parseSprintField('string')).toEqual([]);
    expect(parseSprintField(42)).toEqual([]);
  });
});
