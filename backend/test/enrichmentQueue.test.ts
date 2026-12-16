import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import type { DbClient } from '../src/db/pool.js';
import { enrichAllPending, enrichPendingTenders, isBidSpecificFailure, parseShard, shardClause } from '../src/services/tenders/enrichment.js';

// These tests exercise the real PDF read path (with a fake parser). A developer machine that has
// DISABLE_REMOTE_GEM_FETCH=true in backend/.env would short-circuit that path, so pin the flag for this file.
const savedRemoteFlag = env.DISABLE_REMOTE_GEM_FETCH;
beforeAll(() => {
  env.DISABLE_REMOTE_GEM_FETCH = 'false';
});
afterAll(() => {
  env.DISABLE_REMOTE_GEM_FETCH = savedRemoteFlag;
});

const tenderRow = {
  id: 'x', source: 'GEM', external_id: 'GEM/2026/B/1', title: 'Desktop', ministry: null, department: null,
  organisation: null, location: null, quantity: null, end_date: null, corrigendum_at: null,
  link: 'https://bidplus.gem.gov.in/showbidDocument/10231506', doc_url: null, est_value: null, emd: null,
  turnover_req_lakh: null, experience_req_years: null, mse_exemption: null, startup_exemption: null, mse_preference: null,
  documents: null, summary_hi: null, summary_en: null, extraction_status: 'pending', extraction_meta: {}, raw: {},
};

/** The "select id" query answers with the next batch of ids; every PDF read fails (the failure path is enough here). */
function fakeDb(batches: string[][]) {
  const selects: Array<{ text: string; params: unknown[] }> = [];
  let i = 0;
  const db: DbClient = {
    async query(text: string, params: unknown[] = []) {
      let rows: unknown[] = [];
      if (/select id from public\.tenders/.test(text)) {
        selects.push({ text, params });
        rows = (batches[i++] ?? []).map((id) => ({ id }));
      } else if (/from public\.tenders where id = \$1/.test(text) || /from public\.tenders\s+where external_id = \$1/.test(text)) {
        // the bid lookup by uuid, or by bid number / link (the test ids are not uuids)
        rows = [tenderRow];
      }
      return { rows: rows as never[], rowCount: rows.length, command: '', oid: 0, fields: [] };
    },
  };
  return { db, selects };
}
const failing = { runParser: async () => { throw new Error('GeM did not return a PDF'); } };

describe('reading all pending bids in batches', () => {
  it('keeps going batch after batch until nothing is left, never picking the same bid twice', async () => {
    const { db, selects } = fakeDb([['a', 'b'], ['c'], []]);
    const res = await enrichAllPending(db, { limit: 2, delayMs: 0, maxConsecutiveErrors: 100, deps: failing });
    expect(res).toMatchObject({ picked: 3, failed: 3, batches: 2, stoppedEarly: false, capReached: false });
    expect(selects).toHaveLength(3);
    expect(selects[0].params[2]).toEqual([]);
    expect(selects[1].params[2]).toEqual(['a', 'b']); // already tried in this run
    expect(selects[2].params[2]).toEqual(['a', 'b', 'c']);
  });

  it('stops at maxTotal and says that more are waiting', async () => {
    const { db, selects } = fakeDb([['a', 'b'], ['c', 'd']]);
    const res = await enrichAllPending(db, { limit: 25, maxTotal: 2, delayMs: 0, maxConsecutiveErrors: 100, deps: failing });
    expect(res).toMatchObject({ picked: 2, batches: 1, capReached: true });
    expect(selects).toHaveLength(1);
    expect(selects[0].params[0]).toBe(2); // the batch was cut down to what is left of the cap
  });

  it('stops early when GeM keeps failing', async () => {
    const { db } = fakeDb([['a', 'b', 'c'], ['d']]);
    const res = await enrichAllPending(db, { limit: 3, delayMs: 0, maxConsecutiveErrors: 1, deps: failing });
    expect(res).toMatchObject({ stoppedEarly: true, batches: 1 });
    expect(res.failed).toBe(1);
  });
});

describe('time box', () => {
  it('stops before the next PDF once the deadline has passed', async () => {
    const { db } = fakeDb([['a', 'b']]);
    const res = await enrichPendingTenders(db, { delayMs: 0, deadline: Date.now() - 1, deps: failing });
    expect(res).toEqual({ picked: 2, parsed: 0, failed: 0, failures: [], timeUp: true });
  });

  it('a session over its time stops the multi-batch loop without reading anything', async () => {
    const { db, selects } = fakeDb([['a']]);
    const res = await enrichAllPending(db, { delayMs: 0, deadline: Date.now() - 1, deps: failing });
    expect(res).toMatchObject({ picked: 0, timeUp: true });
    expect(selects).toHaveLength(0);
  });

  it('without a deadline nothing changes', async () => {
    const { db } = fakeDb([['a']]);
    const res = await enrichPendingTenders(db, { delayMs: 0, deps: failing });
    expect(res).toMatchObject({ picked: 1, parsed: 0, failed: 1 });
    expect(res.failures).toHaveLength(1);
  });
});

describe('order of the queue', () => {
  const sql = async (opts: Parameters<typeof enrichPendingTenders>[1]) => {
    const { db, selects } = fakeDb([[]]);
    await enrichPendingTenders(db, { delayMs: 0, ...opts });
    return selects[0].text;
  };

  it('matched bids: best score first', async () => {
    const t = await sql({ onlyMatched: true });
    expect(t).toMatch(/max\(m\.score\)[\s\S]*desc nulls last/);
    expect(t).toMatch(/exists \(select 1 from public\.matches/);
    expect(t).not.toMatch(/interval '3 days'/);
  });

  it('all-bids queue: matched, then 3+ days left, then the rest', async () => {
    const t = await sql({ onlyMatched: false, prioritize: true });
    expect(t.indexOf('max(m.score)')).toBeLessThan(t.indexOf("interval '3 days'"));
    expect(t).not.toMatch(/exists \(select 1 from public\.matches/);
  });

  it('default order is unchanged (soonest closing first)', async () => {
    const t = await sql({});
    expect(t).toMatch(/order by end_date asc nulls last, created_at desc/);
  });
});

describe('shards (several people, each a different part)', () => {
  it('reads "2/4" and rejects anything that is not a valid part', () => {
    expect(parseShard('2/4')).toEqual({ index: 2, count: 4 });
    expect(parseShard(' 4 / 4 ')).toEqual({ index: 4, count: 4 });
    for (const bad of ['0/4', '5/4', '1/1', '1/21', 'a/b', '2', '', undefined, null, '2/4; drop table x']) {
      expect(parseShard(bad as never)).toBeNull();
    }
  });

  it('adds no condition without a shard, and one fixed condition with it', () => {
    expect(shardClause(null)).toBe('');
    expect(shardClause(undefined)).toBe('');
    expect(shardClause({ index: 3, count: 4 })).toContain('% 4) = 2');
  });

  it('puts the shard condition into the query that picks the next bids', async () => {
    const { db, selects } = fakeDb([[]]);
    await enrichPendingTenders(db, { limit: 5, delayMs: 0, shard: { index: 2, count: 4 }, deps: failing });
    expect(selects[0].text).toMatch(/hashtext\(coalesce\(external_id, id::text\)\)::bigint\) % 4\) = 1/);
    const none = fakeDb([[]]);
    await enrichPendingTenders(none.db, { limit: 5, delayMs: 0, deps: failing });
    expect(none.selects[0].text).not.toMatch(/hashtext/);
  });
});

describe('what counts as GeM failing', () => {
  const noDoc = { runParser: async () => { throw Object.assign(new Error('No GeM bid document ID found for this tender'), { statusCode: 404 }); } };
  const emptyPdf = { runParser: async () => { throw Object.assign(new Error('Empty PDF response (0 bytes) from x'), { statusCode: 422 }); } };
  const blocked = { runParser: async () => { throw Object.assign(new Error('Upstream GeM returned HTTP 429 for bid 1'), { statusCode: 429 }); } };

  it('bids with no document or an empty PDF never switch the queue off', async () => {
    const { db } = fakeDb([['a', 'b', 'c', 'd', 'e', 'f']]);
    const res = await enrichAllPending(db, { limit: 6, delayMs: 0, maxConsecutiveErrors: 2, deps: noDoc });
    expect(res.stoppedEarly).toBe(false);
    expect(res.failed).toBe(6);
    expect(res.failures.every((f) => f.bidSpecific)).toBe(true);
    const r2 = await enrichAllPending(fakeDb([['a', 'b', 'c']]).db, { limit: 3, delayMs: 0, maxConsecutiveErrors: 2, deps: emptyPdf });
    expect(r2.stoppedEarly).toBe(false);
  });

  it('a block (HTTP 429) or a download that fails still stops the queue', async () => {
    const r1 = await enrichAllPending(fakeDb([['a', 'b', 'c']]).db, { limit: 3, delayMs: 0, maxConsecutiveErrors: 2, deps: blocked });
    expect(r1).toMatchObject({ stoppedEarly: true });
    expect(r1.failed).toBe(2);
    const r2 = await enrichAllPending(fakeDb([['a', 'b', 'c']]).db, { limit: 3, delayMs: 0, maxConsecutiveErrors: 2, deps: failing });
    expect(r2).toMatchObject({ stoppedEarly: true });
  });

  it('good PDFs between failures reset the count, and every failed bid is listed with its error', async () => {
    let n = 0;
    const flaky = { runParser: async () => { n++; if (n % 3 !== 0) throw new Error('GeM did not return a PDF'); throw new Error('GeM did not return a PDF'); } };
    const { db } = fakeDb([['a', 'b', 'c']]);
    const res = await enrichAllPending(db, { limit: 3, delayMs: 0, maxConsecutiveErrors: 4, deps: flaky });
    expect(res.failures).toHaveLength(3);
    expect(res.failures[0]).toMatchObject({ id: 'a', bid: 'GEM/2026/B/1', bidSpecific: false });
    expect(res.failures[0].error).toMatch(/did not return/);
  });
});

describe('isBidSpecificFailure', () => {
  it('tells the bid’s own problems from GeM trouble', () => {
    expect(isBidSpecificFailure(Object.assign(new Error('x'), { statusCode: 404 }))).toBe(true);
    expect(isBidSpecificFailure(Object.assign(new Error('x'), { statusCode: 422 }))).toBe(true);
    expect(isBidSpecificFailure(Object.assign(new Error('x'), { statusCode: 429 }))).toBe(false);
    expect(isBidSpecificFailure(Object.assign(new Error('x'), { statusCode: 403 }))).toBe(false);
    expect(isBidSpecificFailure(Object.assign(new Error('x'), { statusCode: 502 }))).toBe(false);
    expect(isBidSpecificFailure(new Error('fetch failed'))).toBe(false);
    expect(isBidSpecificFailure(new Error('bid_reader failed to run (python)'))).toBe(false);
    expect(isBidSpecificFailure(new Error('No GeM bid document ID found'))).toBe(true);
  });
});
