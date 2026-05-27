import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const RESET_PATH = resolve(__dirname, 'reset.css');

function readReset(): string {
  return readFileSync(RESET_PATH, 'utf8');
}

describe('reset.css', () => {
  it('defines a :focus-visible outline that uses --color-focus', () => {
    const css = readReset();
    expect(css).toMatch(/:focus-visible/);
    expect(css).toContain('var(--color-focus)');
  });

  it('sets box-sizing: border-box globally', () => {
    const css = readReset();
    expect(css).toMatch(/box-sizing:\s*border-box/);
  });

  it('inherits font on form controls', () => {
    const css = readReset();
    expect(css).toMatch(/button[^{]*\{[^}]*font:\s*inherit/);
  });
});
