import { describe, expect, it } from 'vitest';
import { pickPrimary } from './primary-heuristic.js';
import type { ExtractedLink } from './types.js';

function link(issueKey: string, source: ExtractedLink['source']): ExtractedLink {
  return { issueKey, source, confidence: 'strong', contextSnippet: '' };
}

describe('pickPrimary', () => {
  it('empty input returns undefined', () => {
    expect(pickPrimary([])).toBeUndefined();
  });

  it('branch key wins over title key', () => {
    expect(pickPrimary([link('A-1', 'title'), link('A-2', 'branch')])).toBe('A-2');
  });

  it('title key wins over body key', () => {
    expect(pickPrimary([link('A-2', 'body'), link('A-1', 'title')])).toBe('A-1');
  });

  it('body key wins when only body', () => {
    expect(pickPrimary([link('A-9', 'body')])).toBe('A-9');
  });

  it('commit_footer wins over commit_msg', () => {
    expect(pickPrimary([link('A-1', 'commit_msg'), link('A-2', 'commit_footer')])).toBe('A-2');
  });

  it('most-frequent commit-message key wins when only commit sources', () => {
    const links = [link('A-1', 'commit_msg'), link('A-1', 'commit_msg'), link('A-2', 'commit_msg')];
    expect(pickPrimary(links)).toBe('A-1');
  });

  it('numeric-aware tie-break: A-9 beats A-10', () => {
    const links = [link('A-10', 'branch'), link('A-9', 'branch')];
    expect(pickPrimary(links)).toBe('A-9');
  });

  it('lexicographic tie-break on prefix', () => {
    const links = [link('B-1', 'branch'), link('A-1', 'branch')];
    expect(pickPrimary(links)).toBe('A-1');
  });

  it('deterministic across shuffled input orders', () => {
    const a = [link('A-2', 'title'), link('A-1', 'branch'), link('A-3', 'body')];
    const b = [link('A-3', 'body'), link('A-1', 'branch'), link('A-2', 'title')];
    expect(pickPrimary(a)).toBe(pickPrimary(b));
  });

  it('dev_status_api source ranks below all local signals', () => {
    expect(pickPrimary([link('A-1', 'dev_status_api'), link('A-2', 'body')])).toBe('A-2');
  });
});
