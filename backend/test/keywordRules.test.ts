import { describe, expect, it } from 'vitest';
import { keywordMatchesText } from '../src/services/tenders/keywordMatch.js';
import { applyTrialKeywordRules } from '../src/services/tenders/trialKeywords.js';

describe('keywordMatchesText', () => {
  it('matches phrase and reordered words', () => {
    expect(keywordMatchesText('steel almirah', 'Almirah Steel (Q2)')).toBe(true);
    expect(keywordMatchesText('office chair', 'Office Chairs')).toBe(true);
  });
  it('does not match on a single loose word', () => {
    expect(keywordMatchesText('steel almirah', 'Steel Pipes and Fittings')).toBe(false);
    expect(keywordMatchesText('office chair', 'Office Stationery')).toBe(false);
  });
});

describe('applyTrialKeywordRules', () => {
  it('allows first 3 keywords, rejects a 4th', () => {
    expect(applyTrialKeywordRules([], {}, ['a', 'b', 'c']).ok).toBe(true);
    const r = applyTrialKeywordRules([], {}, ['a', 'b', 'c', 'd']);
    expect(r.ok).toBe(false);
  });
  it('allows one swap per slot, then blocks the same slot', () => {
    const first = applyTrialKeywordRules(['a', 'b', 'c'], {}, ['x', 'b', 'c']);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.swaps).toEqual({ '0': 1 });
    const again = applyTrialKeywordRules(first.keywords, first.swaps, ['y', 'b', 'c']);
    expect(again.ok).toBe(false);
    const other = applyTrialKeywordRules(first.keywords, first.swaps, ['x', 'z', 'c']);
    expect(other.ok).toBe(true);
  });
  it('blocks removing keywords and fills empty slots freely', () => {
    expect(applyTrialKeywordRules(['a', 'b'], {}, ['a']).ok).toBe(false);
    expect(applyTrialKeywordRules(['a'], {}, ['a', 'b']).ok).toBe(true);
  });
  it('unchanged save is fine even after swaps used', () => {
    expect(applyTrialKeywordRules(['x', 'b'], { '0': 1 }, ['x', 'b']).ok).toBe(true);
  });
});
