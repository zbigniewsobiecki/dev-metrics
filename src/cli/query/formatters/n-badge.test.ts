import { describe, expect, it } from 'vitest';
import { formatNBadge } from './n-badge.js';

// ANSI stripper for test assertions (chalk may emit SGR sequences when color:true).
const ANSI_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const stripAnsi = (s: string): string => s.replace(ANSI_RE, '');

describe('formatNBadge', () => {
  it('renders red Unicode circle for n < 30', () => {
    const out = formatNBadge(5, { unicode: true, color: true });
    expect(stripAnsi(out)).toContain('5');
    expect(out).toContain('🔴');
  });

  it('renders amber Unicode circle for 30 ≤ n ≤ 100', () => {
    const out = formatNBadge(47, { unicode: true, color: true });
    expect(stripAnsi(out)).toContain('47');
    expect(out).toContain('🟡');
  });

  it('renders green Unicode circle for n ≥ 100', () => {
    const out = formatNBadge(150, { unicode: true, color: true });
    expect(stripAnsi(out)).toContain('150');
    expect(out).toContain('🟢');
  });

  it('falls back to ASCII !! with no color for n < 30', () => {
    expect(formatNBadge(5, { unicode: false, color: false })).toBe('n=5 !!');
  });

  it('falls back to ASCII ! for amber band', () => {
    expect(formatNBadge(47, { unicode: false, color: false })).toBe('n=47 !');
  });

  it('falls back to ASCII OK for green band', () => {
    expect(formatNBadge(150, { unicode: false, color: false })).toBe('n=150 OK');
  });

  it('handles zero-sample without crashing', () => {
    const out = formatNBadge(0, { unicode: true, color: false });
    expect(out).toContain('0');
    expect(out).toContain('🔴');
  });
});
