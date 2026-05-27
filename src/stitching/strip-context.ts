/*
 * Pre-pass for the Jira-key extractor. Blanks out regions where a
 * Jira-key-shaped token must NOT count as a link: triple-backtick code
 * fences, inline backticks, and URL substrings.
 *
 * Blanking replaces matched regions with equal-length runs of spaces so
 * that byte offsets in the stripped view still align with the original
 * input — this lets the extractor slice `contextSnippet` from the
 * original text using offsets discovered on the stripped view.
 *
 * Unbalanced fences (an opening ``` without a matching close) are left
 * alone: we don't want a stray backtick run to nuke an entire PR body.
 */

const FENCE_RE = /```[\s\S]*?```/g;
const INLINE_RE = /`[^`\n]*`/g;
const URL_RE = /\bhttps?:\/\/\S+/g;
const WWW_RE = /\bwww\.\S+/g;

function blank(text: string, re: RegExp): string {
  return text.replace(re, (m) => ' '.repeat(m.length));
}

export function stripContext(text: string): string {
  if (!text) return text;
  let out = text;
  out = blank(out, FENCE_RE);
  out = blank(out, INLINE_RE);
  out = blank(out, URL_RE);
  out = blank(out, WWW_RE);
  return out;
}

/*
 * Variant that returns per-character attribution for *why* a position
 * was blanked. Used by the extractor to tag `RejectedMatch.reason`.
 * Values: 'fence' | 'inline' | 'url' | null.
 */
export type StripOrigin = 'fence' | 'inline' | 'url' | null;

export function stripContextWithOrigin(text: string): {
  stripped: string;
  origin: StripOrigin[];
} {
  const origin: StripOrigin[] = new Array(text.length).fill(null);
  if (!text) return { stripped: text, origin };

  const markRegion = (re: RegExp, tag: Exclude<StripOrigin, null>): void => {
    for (const m of text.matchAll(re)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      for (let i = start; i < end; i += 1) {
        if (origin[i] === null) origin[i] = tag;
      }
    }
  };

  markRegion(FENCE_RE, 'fence');
  markRegion(INLINE_RE, 'inline');
  markRegion(URL_RE, 'url');
  markRegion(WWW_RE, 'url');

  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i += 1) {
    if (origin[i] !== null) chars[i] = ' ';
  }
  return { stripped: chars.join(''), origin };
}
