import { describe, expect, it } from 'vitest';

describe('web vitest infrastructure', () => {
  it('runs', () => {
    expect(1 + 1).toBe(2);
  });

  it('has jsdom environment available', () => {
    expect(typeof window).toBe('object');
    expect(typeof document).toBe('object');
  });
});
