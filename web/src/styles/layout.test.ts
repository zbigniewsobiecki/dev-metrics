import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const LAYOUT_PATH = resolve(__dirname, 'layout.css');
const CONTROLS_PATH = resolve(__dirname, 'controls.css');

function readFile(path: string): string {
  return readFileSync(path, 'utf8');
}

describe('layout.css', () => {
  it('declares the sidebar grid shell', () => {
    const css = readFile(LAYOUT_PATH);
    expect(css).toMatch(/\.app-shell\s*\{[^}]*grid-template-columns/);
    expect(css).toContain('--sidebar-width');
    expect(css).toContain('--sidebar-width-collapsed');
  });

  it('has a responsive collapse rule via max-width media query', () => {
    const css = readFile(LAYOUT_PATH);
    expect(css).toMatch(/@media \(max-width:/);
  });

  it('sidebar data-collapsed=true selector narrows the grid', () => {
    const css = readFile(LAYOUT_PATH);
    expect(css).toMatch(/\.app-shell:has\(\.sidebar\[data-collapsed='true'\]\)/);
  });
});

describe('controls.css', () => {
  it('declares DateRangePicker, MultiSelect, SegmentedControl, ScopeChip classes', () => {
    const css = readFile(CONTROLS_PATH);
    expect(css).toContain('.date-range-picker');
    expect(css).toContain('.multi-select-popover');
    expect(css).toContain('.segmented-control');
    expect(css).toContain('.scope-chip');
  });

  it('contains no raw hex colors (tokens only)', () => {
    const css = readFile(CONTROLS_PATH).replace(/\/\*[\s\S]*?\*\//g, '');
    const matches = css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
    expect(matches).toEqual([]);
  });
});
