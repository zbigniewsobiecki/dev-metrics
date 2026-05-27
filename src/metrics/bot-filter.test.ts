import { describe, expect, it } from 'vitest';
import { isBot } from './bot-filter.js';

describe('isBot', () => {
  it('detects [bot] suffix', () => {
    expect(isBot({ login: 'dependabot[bot]' })).toBe(true);
  });

  it('detects type=Bot', () => {
    expect(isBot({ login: 'foo', type: 'Bot' })).toBe(true);
  });

  it('returns false for humans', () => {
    expect(isBot({ login: 'alice', type: 'User' })).toBe(false);
  });

  it('honors custom patterns', () => {
    expect(
      isBot({ login: 'renovate-bot' }, { excludeBots: true, botPatterns: ['^renovate'] }),
    ).toBe(true);
  });

  it('skips malformed regex', () => {
    expect(isBot({ login: 'alice' }, { excludeBots: true, botPatterns: ['['] })).toBe(false);
  });
});
