import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const TYPOGRAPHY_PATH = resolve(__dirname, 'typography.css');

function readTypography(): string {
  return readFileSync(TYPOGRAPHY_PATH, 'utf8');
}

describe('typography.css', () => {
  it('declares Inter and JetBrains Mono family tokens', () => {
    const css = readTypography();
    expect(css).toContain('--font-sans');
    expect(css).toContain('--font-mono');
    expect(css).toContain('Inter');
    expect(css).toContain('JetBrains Mono');
  });

  it('declares a 5-step size scale plus hero size', () => {
    const css = readTypography();
    expect(css).toContain('--font-size-xs');
    expect(css).toContain('--font-size-sm');
    expect(css).toContain('--font-size-md');
    expect(css).toContain('--font-size-lg');
    expect(css).toContain('--font-size-xl');
    expect(css).toContain('--font-size-hero');
  });

  it('declares 3 weight tokens', () => {
    const css = readTypography();
    expect(css).toContain('--font-weight-regular');
    expect(css).toContain('--font-weight-medium');
    expect(css).toContain('--font-weight-bold');
  });

  it('declares 3 line-height tokens', () => {
    const css = readTypography();
    expect(css).toContain('--line-height-tight');
    expect(css).toContain('--line-height-normal');
    expect(css).toContain('--line-height-relaxed');
  });

  it('provides a .num utility with tabular-nums', () => {
    const css = readTypography();
    expect(css).toMatch(/\.num\s*\{[^}]*font-variant-numeric:\s*tabular-nums/);
  });

  it('imports @fontsource stylesheets for Inter and JetBrains Mono', () => {
    const css = readTypography();
    expect(css).toContain("@fontsource/inter");
    expect(css).toContain("@fontsource/jetbrains-mono");
  });
});
