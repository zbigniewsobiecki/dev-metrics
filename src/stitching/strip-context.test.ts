import { describe, expect, it } from 'vitest';
import { stripContext } from './strip-context.js';

describe('stripContext', () => {
  it('strips triple-backtick code fences, preserving character offsets', () => {
    const input = 'foo ACME-1\n```\nACME-2 in code\n```\nACME-3';
    const out = stripContext(input);
    expect(out).toHaveLength(input.length);
    expect(out).toContain('ACME-1');
    expect(out).toContain('ACME-3');
    expect(out).not.toContain('ACME-2');
    // Characters INSIDE the fence (and the fence markers themselves) blanked to spaces.
    const fenceStart = input.indexOf('```');
    const fenceEnd = input.indexOf('```', fenceStart + 3) + 3;
    for (let i = fenceStart; i < fenceEnd; i += 1) {
      expect(out[i]).toBe(' ');
    }
  });

  it('strips inline backtick code', () => {
    const input = 'see `ACME-99` in the snippet, also ACME-42';
    const out = stripContext(input);
    expect(out).toHaveLength(input.length);
    expect(out).not.toContain('ACME-99');
    expect(out).toContain('ACME-42');
  });

  it('strips URLs (https and http)', () => {
    const input = 'Fixes https://x.example/ACME-7 and refs ACME-8';
    const out = stripContext(input);
    expect(out).toHaveLength(input.length);
    expect(out).not.toContain('ACME-7');
    expect(out).toContain('ACME-8');
  });

  it('strips bare www. URLs', () => {
    const input = 'See www.example.com/ACME-7 and ACME-8 elsewhere';
    const out = stripContext(input);
    expect(out).not.toContain('ACME-7');
    expect(out).toContain('ACME-8');
  });

  it('preserves character offsets exactly', () => {
    const input = 'abc ```def``` ghi';
    const out = stripContext(input);
    expect(out.length).toBe(input.length);
    expect(out.slice(0, 4)).toBe('abc ');
    expect(out.slice(13)).toBe(' ghi');
  });

  it('unbalanced fence (no closing triple-backtick) does not nuke the rest of the body', () => {
    // Three backticks with no close: the first two may be matched as an empty
    // inline span (harmless blanking), but "ACME-9" after them stays visible.
    const input = 'foo ``` bar ACME-9';
    const out = stripContext(input);
    expect(out.length).toBe(input.length);
    expect(out).toContain('ACME-9');
    expect(out).toContain('bar');
  });

  it('handles empty input', () => {
    expect(stripContext('')).toBe('');
  });

  it('strips multiline fenced blocks with language tags', () => {
    const input = 'before\n```typescript\nACME-5\n```\nafter ACME-6';
    const out = stripContext(input);
    expect(out).not.toContain('ACME-5');
    expect(out).toContain('ACME-6');
  });
});
