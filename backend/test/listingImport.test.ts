import { describe, expect, it } from 'vitest';
import type { DbClient } from '../src/db/pool.js';
import { insertListingRows } from '../src/services/tenders/listingImport.js';
import type { ScraperTenderRow } from '../src/services/tenders/scraperBridge.js';

const COLS = 17;
const future = () => new Date(Date.now() + 5 * 86400000).toISOString();

/** Fake database: pretends the ids in `existing` are already stored; counts what a real INSERT would add. */
function fakeDb(existing: string[] = []) {
  const calls: Array<{ text: string; params: unknown[] }> = [];
  const db: DbClient = {
    async query(text: string, params: unknown[] = []) {
      calls.push({ text, params });
      const rows: Array<{ id: string }> = [];
      for (let i = 0; i < params.length / COLS; i++) {
        if (!existing.includes(String(params[i * COLS + 1]))) rows.push({ id: String(i) });
      }
      return { rows: rows as never[], rowCount: rows.length, command: '', oid: 0, fields: [] };
    },
  };
  return { db, calls };
}

const row = (n: number, extra: Partial<ScraperTenderRow> = {}): ScraperTenderRow => ({
  portal: 'GEM', tender_id: `GEM/2026/B/${n}`, title: `Item ${n}`, closing_date: future(), ...extra,
});

describe('listing import (insert-only)', () => {
  it('only ever inserts: ON CONFLICT DO NOTHING, never an update', async () => {
    const { db, calls } = fakeDb();
    const res = await insertListingRows(db, [row(1), row(2)]);
    expect(res).toEqual({ received: 2, usable: 2, inserted: 2, alreadyThere: 0 });
    expect(calls).toHaveLength(1);
    expect(calls[0].text).toMatch(/insert into public\.tenders/i);
    expect(calls[0].text).toMatch(/on conflict \(source, external_id\) do nothing/i);
    expect(calls[0].text).not.toMatch(/do update|\bupdate\b/i);
  });

  it('leaves tenders that are already stored alone and counts them', async () => {
    const { db } = fakeDb(['GEM/2026/B/2']);
    const res = await insertListingRows(db, [row(1), row(2), row(3)]);
    expect(res).toMatchObject({ usable: 3, inserted: 2, alreadyThere: 1 });
  });

  it('skips rows without id/title, other portals, closed bids, and duplicates inside the list', async () => {
    const { db, calls } = fakeDb();
    const res = await insertListingRows(db, [
      row(1),
      row(1), // duplicate
      { portal: 'GEM', tender_id: 'GEM/2026/B/9', title: null, closing_date: future() },
      { portal: 'GEM', title: 'no id', closing_date: future() },
      row(3, { portal: 'UP_ETENDER' }),
      row(4, { closing_date: new Date(Date.now() - 86400000).toISOString() }),
    ]);
    expect(res).toMatchObject({ received: 6, usable: 1, inserted: 1 });
    expect(calls[0].params).toHaveLength(COLS);
  });

  it('writes in batches of 200 with the right number of parameters', async () => {
    const { db, calls } = fakeDb();
    const res = await insertListingRows(db, Array.from({ length: 450 }, (_, i) => row(i + 1)));
    expect(res.inserted).toBe(450);
    expect(calls.map((c) => c.params.length)).toEqual([200 * COLS, 200 * COLS, 50 * COLS]);
  });

  it('keeps the parent bid of an RA and a plain bid link', async () => {
    const { db, calls } = fakeDb();
    await insertListingRows(db, [
      row(1, {
        detail_url: 'https://bidplus.gem.gov.in/showbidDocument/1001',
        raw_data: { gem_b_id_parent: '555', gem_b_bid_number_parent: 'GEM/2026/B/777' },
        emd: '₹ 34,790',
      }),
    ]);
    const p = calls[0].params;
    expect(p[0]).toBe('GEM');
    expect(p[10]).toBe(34790); // emd
    expect(p[11]).toBe('https://bidplus.gem.gov.in/showbidDocument/1001'); // link
    expect(p[14]).toEqual([]); // keywords_hit
    expect(JSON.parse(String(p[16]))).toEqual({ parent_bid_id: '555', parent_bid_number: 'GEM/2026/B/777' });
  });
});
