import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const STYLES_PATH = resolve(__dirname, 'styles.css');

function readStyles(): string {
  return readFileSync(STYLES_PATH, 'utf8');
}

/**
 * Strip comments so the hex scan doesn't false-positive on documentation
 * sentences that contain example hex codes.
 */
function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('web/src/styles.css', () => {
  it('imports the four foundational CSS layers in the expected order', () => {
    const css = readStyles();
    const resetIdx = css.indexOf("@import './styles/reset.css'");
    const tokensIdx = css.indexOf("@import './styles/tokens.css'");
    const typographyIdx = css.indexOf("@import './styles/typography.css'");
    const motionIdx = css.indexOf("@import './styles/motion.css'");
    expect(resetIdx).toBeGreaterThanOrEqual(0);
    expect(tokensIdx).toBeGreaterThanOrEqual(0);
    expect(typographyIdx).toBeGreaterThanOrEqual(0);
    expect(motionIdx).toBeGreaterThanOrEqual(0);
    // Tokens must come before typography (typography may reference them).
    expect(tokensIdx).toBeLessThan(typographyIdx);
  });

  it('contains no raw hex color values outside comments', () => {
    const css = stripComments(readStyles());
    const hexMatches = css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
    // Allow zero hex references — every color should be a semantic token.
    expect(hexMatches).toEqual([]);
  });

  it('references the semantic color tokens in component rules', () => {
    const css = readStyles();
    expect(css).toContain('var(--color-surface');
    expect(css).toContain('var(--color-text');
    expect(css).toContain('var(--color-border');
    expect(css).toContain('var(--color-brand');
  });

  it('no longer declares the legacy palette variables', () => {
    const css = readStyles();
    // The old --bg, --panel, --accent vars are replaced by semantic tokens.
    expect(css).not.toMatch(/--bg:\s*#/);
    expect(css).not.toMatch(/--panel:\s*#/);
    expect(css).not.toMatch(/--accent:\s*#/);
  });
});
