import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Styles audit — scans every CSS file under web/src except the token
 * definitions themselves for raw hex values. The single source-of-truth
 * for colour literals is web/src/styles/tokens.css; every other file must
 * derive colour from tokens via `var(--…)`.
 */

const CSS_ROOT = resolve(__dirname, '..');
const TOKENS_FILE = resolve(__dirname, '..', 'styles', 'tokens.css');

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full));
    else if (entry.endsWith('.css')) out.push(full);
  }
  return out;
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('no raw hex in any web/src CSS file (outside tokens.css)', () => {
  it('every CSS file derives colour from tokens', () => {
    const files = walk(CSS_ROOT);
    const offenders: Array<{ file: string; hexes: string[] }> = [];
    for (const file of files) {
      if (file === TOKENS_FILE) continue;
      const css = stripComments(readFileSync(file, 'utf8'));
      const hexes = css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
      if (hexes.length > 0) offenders.push({ file: file.replace(CSS_ROOT, '.'), hexes });
    }
    if (offenders.length > 0) {
      const report = offenders
        .map((o) => `  ${o.file}: ${o.hexes.join(', ')}`)
        .join('\n');
      expect.fail(`Raw hex colour literals found outside tokens.css:\n${report}`);
    }
  });
});
