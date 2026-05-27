import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MOTION_PATH = resolve(__dirname, 'motion.css');

function readMotion(): string {
  return readFileSync(MOTION_PATH, 'utf8');
}

describe('motion.css', () => {
  it('declares duration tokens on four scale steps', () => {
    const css = readMotion();
    expect(css).toContain('--motion-duration-instant');
    expect(css).toContain('--motion-duration-fast');
    expect(css).toContain('--motion-duration-normal');
    expect(css).toContain('--motion-duration-slow');
  });

  it('declares easing tokens', () => {
    const css = readMotion();
    expect(css).toContain('--motion-ease-out');
    expect(css).toContain('--motion-ease-in-out');
    expect(css).toMatch(/cubic-bezier\(/);
  });

  it('applies a reduced-motion media query that disables transitions and animations', () => {
    const css = readMotion();
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).toMatch(/transition-duration:\s*0/);
    expect(css).toMatch(/animation-duration:\s*0/);
  });
});
