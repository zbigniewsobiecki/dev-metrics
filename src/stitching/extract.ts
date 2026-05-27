import { stripContextWithOrigin } from './strip-context.js';
import type {
  ExtractedLink,
  ExtractorInput,
  ExtractorResult,
  LinkConfidence,
  LinkSource,
  RejectedMatch,
} from './types.js';

/*
 * Core Jira-key extractor. Walks a single signal source (branch / title /
 * body / commit_msg) and returns every allowlist-passing link plus
 * structured rejections for everything that was token-shape-valid but
 * failed a guardrail.
 *
 * The key quality guarantees (per spec 005):
 *   - Only keys whose prefix is in `allowlist` produce links.
 *   - Keys inside code fences / inline backticks / URLs are rejected.
 *   - Lowercase or mixed-case matches are demoted one confidence tier.
 *   - `SUPERACME-1` is not matched as `ACME-1` (left-flank discipline).
 *   - Output is byte-identical across runs on the same input.
 */

const KEY_RE = /\b([A-Z][A-Z0-9]+)-(\d+)(?!\d)/gi;

const SOURCE_BASELINE: Record<LinkSource, LinkConfidence> = {
  branch: 'strong',
  title: 'medium',
  body: 'medium',
  commit_msg: 'medium',
  commit_footer: 'strong',
  dev_status_api: 'strong',
};

const CONFIDENCE_ORDER: LinkConfidence[] = ['weak', 'medium', 'strong'];

function shiftConfidence(c: LinkConfidence, delta: number): LinkConfidence {
  const idx = CONFIDENCE_ORDER.indexOf(c);
  const next = Math.max(0, Math.min(CONFIDENCE_ORDER.length - 1, idx + delta));
  return CONFIDENCE_ORDER[next] as LinkConfidence;
}

function maxConfidence(a: LinkConfidence, b: LinkConfidence): LinkConfidence {
  return CONFIDENCE_ORDER.indexOf(a) >= CONFIDENCE_ORDER.indexOf(b) ? a : b;
}

function snippetAround(text: string, start: number, end: number, pad = 30): string {
  const s = Math.max(0, start - pad);
  const e = Math.min(text.length, end + pad);
  return text.slice(s, e).replace(/\s+/g, ' ').trim();
}

/*
 * Detect Git-trailer lines at the tail of a commit body. A trailer is
 * "Refs|Closes|Fixes|Jira|Issue: KEY-123" on a line in the trailing
 * block. Returns the character-offset range `[start, end)` covering all
 * trailer lines, or null if none.
 */
function findTrailerRange(text: string): [number, number] | null {
  // Trailer block: contiguous tail lines each matching the trailer shape,
  // preceded by a blank line (or start of text).
  const trailerLineRe =
    /^[ \t]*(Refs|Closes|Fixes|Jira|Issue)[ \t]*:[ \t]*[A-Z][A-Z0-9]+-\d+[ \t]*$/i;
  const lines = text.split('\n');
  let i = lines.length - 1;
  // skip trailing blank lines
  while (i >= 0 && (lines[i] ?? '').trim() === '') i -= 1;
  // scan upward while trailer-shaped
  let firstTrailer = -1;
  while (i >= 0 && trailerLineRe.test(lines[i] ?? '')) {
    firstTrailer = i;
    i -= 1;
  }
  if (firstTrailer === -1) return null;
  // require blank line above (or start-of-text)
  if (i >= 0 && (lines[i] ?? '').trim() !== '') return null;
  // compute character offsets
  let start = 0;
  for (let k = 0; k < firstTrailer; k += 1) start += (lines[k] ?? '').length + 1;
  const end = text.length;
  return [start, end];
}

function isAtSubjectLineStart(text: string, offset: number): boolean {
  if (offset === 0) return true;
  // walk back past optional whitespace and bracket punctuation
  let i = offset - 1;
  while (i >= 0 && /[\s[(]/.test(text[i] ?? '')) i -= 1;
  return i < 0 || text[i] === '\n';
}

function leftFlankIsAlpha(text: string, offset: number): boolean {
  if (offset === 0) return false;
  return /[A-Za-z]/.test(text[offset - 1] ?? '');
}

export function extract(input: ExtractorInput): ExtractorResult {
  const { source, text, allowlist, isCommitBody } = input;
  if (!text) return { links: [], rejected: [] };

  const { origin } = stripContextWithOrigin(text);
  const trailerRange = isCommitBody ? findTrailerRange(text) : null;

  const linksMap = new Map<string, ExtractedLink & { offset: number }>();
  const rejected: Array<RejectedMatch & { offset: number }> = [];

  // We scan the ORIGINAL text so that tokens inside blanked regions are
  // still observed and can produce structured rejections. The origin map
  // tells us whether each matched range was blanked and why.
  KEY_RE.lastIndex = 0;
  let m: RegExpExecArray | null = KEY_RE.exec(text);
  while (m !== null) {
    const matched = m[0];
    const prefixRaw = m[1] ?? '';
    const numStr = m[2] ?? '';
    const start = m.index;
    const end = start + matched.length;
    const original = matched;

    let blankedOrigin: (typeof origin)[number] = null;
    for (let i = start; i < end; i += 1) {
      const o = origin[i] ?? null;
      if (o !== null) {
        blankedOrigin = o;
        break;
      }
    }
    if (blankedOrigin) {
      rejected.push({
        rawToken: original,
        reason: blankedOrigin === 'url' ? 'inside_url' : 'inside_code_block',
        source,
        contextSnippet: snippetAround(text, start, end),
        offset: start,
      });
      m = KEY_RE.exec(text);
      continue;
    }

    // Left-flank discipline: reject SUPERACME-1 etc.
    if (leftFlankIsAlpha(text, start)) {
      rejected.push({
        rawToken: original,
        reason: 'word_boundary',
        source,
        contextSnippet: snippetAround(text, start, end),
        offset: start,
      });
      m = KEY_RE.exec(text);
      continue;
    }

    const prefixUpper = prefixRaw.toUpperCase();
    const issueKey = `${prefixUpper}-${numStr}`;

    if (!allowlist.has(prefixUpper)) {
      rejected.push({
        rawToken: original,
        reason: 'not_in_allowlist',
        source,
        contextSnippet: snippetAround(text, start, end),
        offset: start,
      });
      m = KEY_RE.exec(text);
      continue;
    }

    // Determine effective source and confidence.
    let effectiveSource: LinkSource = source;
    let confidence: LinkConfidence = SOURCE_BASELINE[source];

    if (trailerRange && start >= trailerRange[0] && start < trailerRange[1]) {
      effectiveSource = 'commit_footer';
      confidence = SOURCE_BASELINE.commit_footer;
    }

    const isAllCaps = prefixRaw === prefixUpper;

    // Position bump: prefix at start of string (or of subject line) — only for
    // all-caps matches. A mixed-case prefix already signals the author broke
    // convention, so they don't get the bump.
    const isPrefixAtStart =
      isAllCaps &&
      (effectiveSource === 'title' || effectiveSource === 'commit_msg') &&
      isAtSubjectLineStart(text, start);
    if (isPrefixAtStart) confidence = shiftConfidence(confidence, +1);

    // Case demotion: non-all-caps original matched → demote one tier.
    if (!isAllCaps) confidence = shiftConfidence(confidence, -1);

    const existing = linksMap.get(`${issueKey}|${effectiveSource}`);
    if (existing) {
      existing.confidence = maxConfidence(existing.confidence, confidence);
    } else {
      linksMap.set(`${issueKey}|${effectiveSource}`, {
        issueKey,
        source: effectiveSource,
        confidence,
        contextSnippet: snippetAround(text, start, end),
        offset: start,
      });
    }

    m = KEY_RE.exec(text);
  }

  const links = Array.from(linksMap.values())
    .sort((a, b) => a.offset - b.offset)
    .map(({ offset: _offset, ...rest }) => rest);
  const sortedRejected = rejected
    .sort((a, b) => a.offset - b.offset)
    .map(({ offset: _offset, ...rest }) => rest);

  return { links, rejected: sortedRejected };
}
