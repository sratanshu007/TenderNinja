import { describe, expect, it } from 'vitest';
import type { DbClient } from '../src/db/pool.js';
import { keywordPatterns, likeEscape, loadCandidates } from '../src/services/tenders/candidateFilter.js';

const profile = (keywords: string[], productsText: string | null = null, sources = ['GEM']) =>
  ({ offerings: { keywords, productsText, excludeWords: [], sources } }) as never;

function fakeDb() {
  const calls: Array<{ text: string; params: unknown[] }> = [];
  const db: DbClient = {
    async query(text: string, params: unknown[] = []) {
      calls.push({ text, params });
      return { rows: [{ id: 't1' }] as never[], rowCount: 1, command: '', oid: 0, fields: [] };
    },
  };
  return { db, calls };
}

describe('keyword patterns (same word rules as the eligibility engine)', () => {
  it('uses the whole phrase and every word with 4+ letters', () => {
    expect(keywordPatterns(profile(['IT Solution']))).toEqual(['it solution', 'solution']);
    expect(keywordPatterns(profile(['LED & Lights']))).toEqual(['led & lights', 'lights']);
  });

  it('adds products-text tokens of 3+ letters', () => {
    const p = keywordPatterns(profile(['cleaning'], 'Mop; Broom, ac'));
    expect(p).toContain('cleaning');
    expect(p).toContain('mop');
    expect(p).toContain('broom');
    expect(p).not.toContain('ac');
  });

  it('removes duplicates and caps the list', () => {
    expect(keywordPatterns(profile(['pump', 'Pump ']))).toEqual(['pump']);
    const many = Array.from({ length: 500 }, (_, i) => `keyword${i}`);
    expect(keywordPatterns(profile(many)).length).toBe(300);
  });

  it('escapes LIKE wildcards', () => {
    expect(likeEscape('50%_x\\')).toBe('50\\%\\_x\\\\');
  });
});

describe('loading candidates', () => {
  it('filters in SQL by the business keywords and its sources', async () => {
    const { db, calls } = fakeDb();
    const rows = await loadCandidates(db, profile(['IT Solution'], null, ['GEM']), 5000);
    expect(rows).toHaveLength(1);
    expect(calls[0].text).toMatch(/like any\(\$2::text\[\]\)/);
    expect(calls[0].text).toMatch(/source = any\(\$1::text\[\]\)/);
    expect(calls[0].params).toEqual([['GEM'], ['%it solution%', '%solution%'], 5000]);
  });

  it('keeps the old "newest 300" behaviour for a business with no keywords', async () => {
    const { db, calls } = fakeDb();
    await loadCandidates(db, profile([]), 5000);
    expect(calls[0].text).not.toMatch(/like any/);
    expect(calls[0].params).toEqual([['GEM'], 300]);
  });
});
