import { describe, expect, it } from 'vitest';
import { parseFilters } from './filter-schema.js';

const base = { from: '2026-03-01', to: '2026-04-01' };

describe('parseFilters', () => {
  it('accepts minimal { from, to }', () => {
    const s = parseFilters(base);
    expect(s.from).toBe('2026-03-01');
    expect(s.to).toBe('2026-04-01');
    expect(s.repos).toBeUndefined();
    expect(s.team).toBeUndefined();
  });

  it('splits CSV repos into an array', () => {
    const s = parseFilters({ ...base, repos: 'a/b,c/d' });
    expect(s.repos).toEqual(['a/b', 'c/d']);
  });

  it('passes arrays through unchanged', () => {
    const s = parseFilters({ ...base, repos: ['a/b', 'c/d'] });
    expect(s.repos).toEqual(['a/b', 'c/d']);
  });

  it("coerces includeBots='true' to boolean true", () => {
    const s = parseFilters({ ...base, includeBots: 'true' });
    expect(s.includeBots).toBe(true);
  });

  it("coerces includeBots='false' to boolean false", () => {
    const s = parseFilters({ ...base, includeBots: 'false' });
    expect(s.includeBots).toBe(false);
  });

  it("coerces boardId='42' to number 42", () => {
    const s = parseFilters({ ...base, boardId: '42' });
    expect(s.boardId).toBe(42);
  });

  it('preserves team=null', () => {
    const s = parseFilters({ ...base, team: null as unknown as string });
    expect(s.team).toBeNull();
  });

  it('throws when from/to are missing', () => {
    expect(() => parseFilters({})).toThrow();
  });
});
