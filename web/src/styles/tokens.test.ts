import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const TOKENS_PATH = resolve(__dirname, 'tokens.css');

function readTokens(): string {
  return readFileSync(TOKENS_PATH, 'utf8');
}

const REQUIRED_TOKENS = [
  '--color-surface',
  '--color-surface-raised',
  '--color-surface-sunken',
  '--color-text',
  '--color-text-muted',
  '--color-text-subtle',
  '--color-brand',
  '--color-brand-subtle',
  '--color-good',
  '--color-warn',
  '--color-warn-surface',
  '--color-bad',
  '--color-bad-surface',
  '--color-border',
  '--color-border-strong',
  '--color-focus',
  '--color-overlay',
  '--chart-1',
  '--chart-2',
  '--chart-3',
  '--chart-4',
  '--chart-5',
  '--chart-6',
];

describe('tokens.css', () => {
  it('declares every required semantic token name', () => {
    const css = readTokens();
    for (const name of REQUIRED_TOKENS) {
      expect(css, `missing ${name}`).toContain(name);
    }
  });

  it('defines dark-theme overrides via [data-theme="dark"]', () => {
    const css = readTokens();
    expect(css).toMatch(/\[data-theme="dark"\]/);
  });

  it('defines a prefers-color-scheme dark fallback for users without explicit theme', () => {
    const css = readTokens();
    expect(css).toMatch(/@media \(prefers-color-scheme: dark\)/);
  });

  it('expresses color tokens in the oklch() color space', () => {
    const css = readTokens();
    // Every color token value should use oklch(...) — perceptually uniform palette.
    // Allow %, numbers, slashes (alpha), spaces inside the function.
    const oklchCount = (css.match(/oklch\([^)]+\)/g) ?? []).length;
    // We have 20+ tokens × at least 2 themes = 40+ oklch values minimum.
    expect(oklchCount).toBeGreaterThanOrEqual(40);
  });
});
