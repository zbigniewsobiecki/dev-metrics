import { describe, expect, it } from 'vitest';
import { extract } from './extract.js';
import type { LinkSource } from './types.js';

const ACME = new Set(['ACME']);
const ACME_ABC = new Set(['ACME', 'ABC']);

function run(source: LinkSource, text: string, allowlist = ACME, isCommitBody = false) {
  return extract({ source, text, allowlist, isCommitBody });
}

describe('extract — allowlist', () => {
  it('allowlist match produces link', () => {
    const r = run('title', 'feat(ACME-123): x');
    expect(r.links).toHaveLength(1);
    expect(r.links[0]?.issueKey).toBe('ACME-123');
  });

  it('allowlist miss is rejected with reason="not_in_allowlist"', () => {
    const r = run('body', 'UTF-8 encoding refs here');
    expect(r.links).toHaveLength(0);
    expect(r.rejected).toContainEqual(
      expect.objectContaining({ rawToken: 'UTF-8', reason: 'not_in_allowlist' }),
    );
  });

  it('rejects classic false-positive tokens', () => {
    // CVE-2023-1234 is observed as two shape-matches (CVE-2023 then 1234 is
    // a naked number, so only CVE-2023 hits the regex). Invariant under test:
    // none of these decoys ever produce a link, and each produces at least
    // one "not_in_allowlist" rejection.
    const decoys = ['RFC-2119', 'ISO-8601', 'CVE-2023', 'HTTP-2', 'HTTP-500'];
    for (const d of decoys) {
      const r = run('body', `see ${d} for details`);
      expect(r.links).toHaveLength(0);
      expect(
        r.rejected.some(
          (m) => m.rawToken.toUpperCase() === d.toUpperCase() && m.reason === 'not_in_allowlist',
        ),
      ).toBe(true);
    }
  });

  it('lowercase version-style tokens (node-20, postgres-14) are not matched as keys', () => {
    // All-lowercase prefix — our regex requires [A-Z][A-Z0-9]+ case-insensitively,
    // so node-20 matches by shape, but allowlist rejects it.
    const r = run('body', 'on node-20 and postgres-14');
    expect(r.links).toHaveLength(0);
  });

  it('multiple projects in allowlist both match', () => {
    const r = run('body', 'ref ACME-1 and ABC-99', ACME_ABC);
    expect(r.links).toHaveLength(2);
    expect(r.links.map((l) => l.issueKey).sort()).toEqual(['ABC-99', 'ACME-1']);
  });

  it('empty allowlist produces zero links, only rejections', () => {
    const r = extract({ source: 'body', text: 'ACME-1 and ABC-2', allowlist: new Set() });
    expect(r.links).toHaveLength(0);
    expect(r.rejected.length).toBeGreaterThanOrEqual(2);
  });
});

describe('extract — case handling', () => {
  it('uppercase branch match → strong confidence', () => {
    const r = run('branch', 'feat/ACME-1-foo');
    expect(r.links[0]?.confidence).toBe('strong');
  });

  it('lowercase branch match → demoted to medium (from strong baseline)', () => {
    const r = run('branch', 'feat/acme-1-foo');
    expect(r.links).toHaveLength(1);
    expect(r.links[0]?.confidence).toBe('medium');
    expect(r.links[0]?.issueKey).toBe('ACME-1');
  });

  it('mixed-case title → demoted from medium to weak', () => {
    const r = run('title', '[Acme-1] bar');
    expect(r.links[0]?.confidence).toBe('weak');
  });

  it('issueKey is always normalized to uppercase', () => {
    const r = run('body', 'acme-42 happened');
    expect(r.links[0]?.issueKey).toBe('ACME-42');
  });
});

describe('extract — source-tier baselines', () => {
  it('body baseline medium', () => {
    const r = run('body', 'reference ACME-1 in prose');
    expect(r.links[0]?.confidence).toBe('medium');
  });

  it('title baseline medium, prefix position bumps to strong', () => {
    const rMid = run('title', 'bar: ACME-1 fix');
    expect(rMid.links[0]?.confidence).toBe('medium');
    const rPrefix = run('title', 'ACME-1 fix');
    expect(rPrefix.links[0]?.confidence).toBe('strong');
  });

  it('commit_msg at subject-line start bumps to strong', () => {
    const r = run('commit_msg', 'ACME-1: did the thing');
    expect(r.links[0]?.confidence).toBe('strong');
  });

  it('commit_msg mid-sentence stays medium', () => {
    const r = run('commit_msg', 'fix: refs ACME-1 later');
    expect(r.links[0]?.confidence).toBe('medium');
  });
});

describe('extract — context exclusion', () => {
  it('key inside triple-backtick fence is rejected with reason="inside_code_block"', () => {
    const text = 'text\n```\nACME-5 in code\n```\nand ACME-6 outside';
    const r = run('body', text);
    expect(r.links.map((l) => l.issueKey)).toEqual(['ACME-6']);
    expect(
      r.rejected.some((m) => m.rawToken === 'ACME-5' && m.reason === 'inside_code_block'),
    ).toBe(true);
  });

  it('key inside inline backticks is rejected', () => {
    const r = run('body', 'see `ACME-5` referenced, also ACME-6');
    expect(r.links.map((l) => l.issueKey)).toEqual(['ACME-6']);
    expect(r.rejected.some((m) => m.reason === 'inside_code_block')).toBe(true);
  });

  it('key inside URL is rejected with reason="inside_url"', () => {
    const r = run('body', 'see https://x.example/ACME-5 and ACME-6');
    expect(r.links.map((l) => l.issueKey)).toEqual(['ACME-6']);
    expect(r.rejected.some((m) => m.reason === 'inside_url')).toBe(true);
  });
});

describe('extract — word boundaries', () => {
  it('ACME-12345 is one token, does not also match ACME-1234', () => {
    const r = run('body', 'ACME-12345 here');
    expect(r.links.map((l) => l.issueKey)).toEqual(['ACME-12345']);
  });

  it('SUPERACME-1 is not matched as ACME-1', () => {
    const r = run('body', 'SUPERACME-1 blah');
    expect(r.links.map((l) => l.issueKey)).toEqual([]);
  });

  it('ACME-123 followed by punctuation matches', () => {
    const r = run('body', 'closes (ACME-123), fixes ACME-124.');
    expect(r.links.map((l) => l.issueKey).sort()).toEqual(['ACME-123', 'ACME-124']);
  });
});

describe('extract — multi-key and dedup', () => {
  it('multiple distinct keys produce multiple links', () => {
    const r = run('body', 'closes ACME-1 and ACME-2');
    expect(r.links.map((l) => l.issueKey)).toEqual(['ACME-1', 'ACME-2']);
  });

  it('duplicate key collapses to one link at highest confidence', () => {
    const r = run('body', 'ACME-1 ... and acme-1 again');
    const acme1 = r.links.filter((l) => l.issueKey === 'ACME-1');
    expect(acme1).toHaveLength(1);
    // Baseline is 'medium' for body. Uppercase stays at medium; lowercase demotes.
    // Uppercase wins the tier.
    expect(acme1[0]?.confidence).toBe('medium');
  });
});

describe('extract — footer detection', () => {
  it('trailer-style footer line in commit body is tagged commit_footer / strong', () => {
    const msg = 'feat: implement thing\n\nLonger body here.\n\nRefs: ACME-1';
    const r = extract({ source: 'body', text: msg, allowlist: ACME, isCommitBody: true });
    expect(r.links[0]?.source).toBe('commit_footer');
    expect(r.links[0]?.confidence).toBe('strong');
  });

  it('trailer shape inline in prose is not a footer', () => {
    const msg = 'we had a conversation, Refs: ACME-1 was mentioned, continuing...';
    const r = extract({ source: 'body', text: msg, allowlist: ACME, isCommitBody: true });
    expect(r.links[0]?.source).toBe('body');
    expect(r.links[0]?.confidence).toBe('medium');
  });

  it('non-commit-body input never produces commit_footer source', () => {
    const msg = 'subject\n\nbody\n\nRefs: ACME-1';
    const r = extract({ source: 'body', text: msg, allowlist: ACME, isCommitBody: false });
    expect(r.links[0]?.source).toBe('body');
  });
});

describe('extract — determinism and defensive inputs', () => {
  it('identical inputs produce byte-identical outputs', () => {
    const a = run('body', 'closes ACME-1 and acme-2 and inline `ACME-99` refs');
    const b = run('body', 'closes ACME-1 and acme-2 and inline `ACME-99` refs');
    expect(a).toEqual(b);
  });

  it('links sorted by first-occurrence offset', () => {
    const r = run('body', 'first ACME-3, then ACME-1, then ACME-2');
    expect(r.links.map((l) => l.issueKey)).toEqual(['ACME-3', 'ACME-1', 'ACME-2']);
  });

  it('empty text returns empty result without throwing', () => {
    const r = run('body', '');
    expect(r).toEqual({ links: [], rejected: [] });
  });

  it('context snippets are non-empty for each link', () => {
    const r = run('body', 'closes ACME-1');
    expect((r.links[0]?.contextSnippet ?? '').length).toBeGreaterThan(0);
  });
});
