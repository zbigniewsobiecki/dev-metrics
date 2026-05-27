import { describe, expect, it } from 'vitest';
import { formatSpaceBadge } from './space-badge.js';

describe('formatSpaceBadge', () => {
  it('renders a single dimension', () => {
    expect(formatSpaceBadge(['E'])).toBe('E');
  });

  it('joins two with an interpunct', () => {
    expect(formatSpaceBadge(['S', 'P'])).toBe('S·P');
  });

  it('preserves input order (no sort)', () => {
    expect(formatSpaceBadge(['E', 'C', 'A'])).toBe('E·C·A');
  });

  it('returns empty string for empty array', () => {
    expect(formatSpaceBadge([])).toBe('');
  });
});
