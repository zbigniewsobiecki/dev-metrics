import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Anti-pattern audit — static source scan for forbidden UI patterns.
 * Deliberately a tripwire, not a replacement for design review
 * (see docs/anti-patterns.md "Visual honesty").
 */

const SRC = resolve(__dirname, '..');
const PAGES = resolve(__dirname, '..', 'pages');
const COMPONENTS = resolve(__dirname, '..', 'components');

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full));
    else if (entry.endsWith('.tsx') || entry.endsWith('.ts')) out.push(full);
  }
  return out;
}

function readTs(path: string): string {
  return readFileSync(path, 'utf8');
}

function stripCommentsAndStrings(src: string): string {
  // Strip // and /* */ comments first.
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
}

describe('anti-pattern audit', () => {
  it('no bare "Loading…" text string in page source files (must use Skeleton*)', () => {
    const pageFiles = walk(PAGES).filter((f) => !f.endsWith('.test.tsx'));
    const offenders: string[] = [];
    for (const file of pageFiles) {
      const src = readTs(file);
      // Look for literal JSX "Loading…" strings in non-test files.
      if (/>\s*Loading(?:[\u2026.]{1,3})?\s*</.test(src)) {
        offenders.push(file.replace(SRC, '.'));
      }
    }
    expect(offenders, `Pages still render bare "Loading…" text:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('no <div className="error"> in page source files (must use ErrorCard)', () => {
    const pageFiles = walk(PAGES).filter((f) => !f.endsWith('.test.tsx'));
    const offenders: string[] = [];
    for (const file of pageFiles) {
      const src = stripCommentsAndStrings(readTs(file));
      if (/className=["']error["']/.test(src)) {
        offenders.push(file.replace(SRC, '.'));
      }
    }
    expect(offenders, `Pages still use raw className="error":\n${offenders.join('\n')}`).toEqual([]);
  });

  it('no per-engineer ranking markers in page or component source', () => {
    const files = [...walk(PAGES), ...walk(COMPONENTS)].filter((f) => !f.endsWith('.test.tsx'));
    const banned = [
      /data-role=["']leaderboard["']/,
      /className=["']leaderboard["']/,
      /\brank\s*:\s*\d+/i,
    ];
    const offenders: string[] = [];
    for (const file of files) {
      const src = stripCommentsAndStrings(readTs(file));
      for (const rx of banned) {
        if (rx.test(src)) offenders.push(`${file.replace(SRC, '.')} (${rx})`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('Footer component is exported and carries the anti-leaderboard line', () => {
    const src = readTs(resolve(COMPONENTS, 'Footer.tsx'));
    expect(src).toMatch(/No engineer leaderboards/i);
    expect(src).toMatch(/No lone means/i);
  });

  it('no lone-mean rendering on distribution components (arithmetic mean forbidden on dists)', () => {
    const src = readTs(resolve(COMPONENTS, 'Boxplot.tsx'));
    // The Boxplot MUST render n and percentiles. Assert it does NOT expose a mean() or .mean.
    expect(src).not.toMatch(/\bmean\s*:\s*number/);
    expect(src).not.toMatch(/\.mean\b/);
  });
});
