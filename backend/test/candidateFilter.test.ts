import { describe, expect, it } from 'vitest';
import type { DbClient } from '../src/db/pool.js';
import { keywordPatterns, loadCandidates } from '../src/services/tenders/candidateFilter.js';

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
  it('makes one pattern per alternative of "A & B", each needing all of its words', () => {
    const p = keywordPatterns(profile(['Cement & TMT Steel Bars']));
    expect(p).toHaveLength(2);
    expect(p[0]).toContain('cement');
    expect(p[1]).toContain('tmt');
    expect(p[1]).toContain('steel');
    expect(p[1]).toContain('bar');
  });

  it('adds products-text tokens of 3+ letters', () => {
    const p = keywordPatterns(profile(['cleaning'], 'Mop; Broom, ac'));
    expect(p.some((x) => x.includes('cleaning'))).toBe(true);
    expect(p.some((x) => x.includes('mop'))).toBe(true);
    expect(p.some((x) => x.includes('broom'))).toBe(true);
    expect(p.some((x) => x.includes('(?=.*\\m(?:ac'))).toBe(false);
  });

  it('removes duplicates and caps the list', () => {
    expect(keywordPatterns(profile(['pump', 'Pump ']))).toHaveLength(1);
    const many = Array.from({ length: 500 }, (_, i) => `keyword${i}`);
    expect(keywordPatterns(profile(many)).length).toBe(300);
  });

  it('gives no pattern for a keyword made only of vague words', () => {
    expect(keywordPatterns(profile(['material']))).toEqual([]);
  });
});

describe('loading candidates', () => {
  it('filters in SQL by the business keywords and its sources', async () => {
    const { db, calls } = fakeDb();
    const rows = await loadCandidates(db, profile(['IT Solution'], null, ['GEM']), 5000);
    expect(rows).toHaveLength(1);
    expect(calls[0].text).toMatch(/lower\(title\) ~ any\(\$2::text\[\]\)/);
    expect(calls[0].text).toMatch(/source = any\(\$1::text\[\]\)/);
    expect(calls[0].params[0]).toEqual(['GEM']);
    expect((calls[0].params[1] as string[]).length).toBeGreaterThan(0);
    expect(calls[0].params[2]).toBe(5000);
  });

  it('keeps the old "newest 300" behaviour for a business with no keywords', async () => {
    const { db, calls } = fakeDb();
    await loadCandidates(db, profile([]), 5000);
    expect(calls[0].text).not.toMatch(/~ any/);
    expect(calls[0].params).toEqual([['GEM'], 300]);
  });

  it('selects nothing for keywords that are only vague words', async () => {
    const { db, calls } = fakeDb();
    expect(await loadCandidates(db, profile(['material']), 5000)).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});
