import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { READER_PYTHON } from './helpers/readerPython.js';
import { canFetchNow, gemFetchStatusToday, isWithinFetchWindow, runDailyGemFetch } from '../src/services/tenders/dailyFetch.js';

env.DISABLE_REMOTE_GEM_FETCH = 'false';
import { MemoryPdfStore, emptyKey, pdfKey, setPdfStoreForTest } from '../src/services/tenders/pdfCache.js';
import { defaultFetchPdfWithFallback, getOrParseTenderDetails } from '../src/services/tenders/pdfService.js';

const READER_DIR = path.resolve(__dirname, '../../gem_bid_reader');
function samplePdf(): Buffer {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'tn-')), 's.pdf');
  execFileSync(READER_PYTHON, ['-c', `from tests.make_samples import table_pdf; table_pdf(${JSON.stringify(file)})`], {
    cwd: READER_DIR, env: { ...process.env, PYTHONPATH: READER_DIR },
  });
  return readFileSync(file);
}
const PDF = samplePdf();

/** Fake GeM: counts every request it gets. */
function fakeGem() {
  const hits: string[] = [];
  const fn = vi.fn(async (input: string | URL) => {
    const url = String(input);
    hits.push(url);
    if (url.includes('/showbidDocument/')) {
      if (url.endsWith('/1000')) return new Response(new Uint8Array(0), { status: 200 }); // empty RA document
      return new Response(new Uint8Array(PDF), { headers: { 'content-type': 'application/pdf' } });
    }
    if (url.endsWith('/all-bids')) {
      return new Response('<input name="csrf_bd_gem_nk" value="tok">', { headers: { 'set-cookie': 'ci=1' } });
    }
    if (url.includes('/all-bids-data')) {
      return Response.json({
        response: {
          response: {
            docs: [
              { b_id: [5001], b_bid_number: ['GEM/2026/B/5001'], b_category_name: ['Laptop'], final_end_date_sort: ['2030-12-04T11:00:00Z'] },
            ]
          }
        }
      });
    }
    throw new TypeError('fetch failed'); // scraper service not running
  });
  return { fn, gemHits: () => hits.filter((h) => h.includes('gem.gov.in')) };
}

let store: MemoryPdfStore;
beforeEach(() => {
  store = new MemoryPdfStore();
  setPdfStoreForTest(store);
});
afterEach(() => vi.unstubAllGlobals());

describe('PDF cache: each GeM document downloaded once', () => {
  it('second request is served from the cache', async () => {
    const gem = fakeGem();
    vi.stubGlobal('fetch', gem.fn);
    const a = await defaultFetchPdfWithFallback('2001', null);
    const b = await defaultFetchPdfWithFallback('2001', null);
    expect(a.fromCache).toBe(false);
    expect(b.fromCache).toBe(true);
    expect(gem.gemHits().length).toBe(1);
    expect(store.items.has(pdfKey('2001'))).toBe(true);
  });

  it('remembers an empty RA document and uses the parent bid from cache', async () => {
    const gem = fakeGem();
    vi.stubGlobal('fetch', gem.fn);
    const a = await defaultFetchPdfWithFallback('1000', '2002');
    expect(a.fromParentBid).toBe(true);
    expect(store.items.has(emptyKey('1000'))).toBe(true);
    const b = await defaultFetchPdfWithFallback('1000', '2002');
    expect(b.fromCache).toBe(true);
    expect(gem.gemHits().length).toBe(2); // 1000 once (empty), 2002 once
  });

  it('parallel requests share one download', async () => {
    const gem = fakeGem();
    vi.stubGlobal('fetch', gem.fn);
    await Promise.all([defaultFetchPdfWithFallback('3001', null), defaultFetchPdfWithFallback('3001', null)]);
    expect(gem.gemHits().length).toBe(1);
  });
});

describe('daily gate rules', () => {
  // 2026-12-03 00:45Z = 06:15 IST (inside the 06:00-06:30 window); 01:15Z = 06:45 IST (outside)
  const inWindow = Date.parse('2026-12-03T00:45:00Z');
  const outside = Date.parse('2026-12-03T01:15:00Z');
  const fresh = { okToday: false, failedToday: 0, lastRunAt: null };

  it('scrapes once per day, only inside the 06:00-06:30 IST window', () => {
    expect(canFetchNow(fresh, inWindow)).toEqual({ allowed: true, reason: 'due' });
    expect(canFetchNow(fresh, outside)).toEqual({ allowed: false, reason: 'outside_fetch_window' });
    expect(canFetchNow(fresh, Date.parse('2026-12-02T23:59:00Z')).allowed).toBe(false); // 05:29 IST
    expect(canFetchNow({ okToday: true, failedToday: 0, lastRunAt: new Date(inWindow) }, inWindow).reason).toBe('already_fetched_today');
  });

  it('never retries a failed attempt the same day, not even inside the window', () => {
    const failed = { okToday: false, failedToday: 1, lastRunAt: new Date(inWindow - 5 * 60000) };
    expect(canFetchNow(failed, inWindow)).toEqual({ allowed: false, reason: 'already_attempted_today' });
  });

  it('window edges: starts at 06:00, ends before 06:30', () => {
    expect(isWithinFetchWindow(new Date('2026-12-03T00:29:00Z'), '06:00', 30)).toBe(false); // 05:59
    expect(isWithinFetchWindow(new Date('2026-12-03T00:30:00Z'), '06:00', 30)).toBe(true); // 06:00
    expect(isWithinFetchWindow(new Date('2026-12-03T00:59:00Z'), '06:00', 30)).toBe(true); // 06:29
    expect(isWithinFetchWindow(new Date('2026-12-03T01:00:00Z'), '06:00', 30)).toBe(false); // 06:30
  });
});

// ---- Real Postgres (runs when TEST_DATABASE_URL points to a database with supabase/schema.sql) ----
const PG_URL = process.env.TEST_DATABASE_URL;
describe.skipIf(!PG_URL)('with a real database', () => {
  // these tests are about caching/once-a-day, not the clock: make the fetch window cover the whole day
  beforeAll(() => {
    env.GEM_DAILY_FETCH_TIME = '00:00';
    env.GEM_FETCH_WINDOW_MINUTES = 1440;
  });
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: PG_URL });
    await pool.query(`truncate public.run_logs, public.job_locks, public.matches, public.tenders, public.businesses, public.profiles cascade`);
    await pool.query(`insert into public.profiles (id, role) values ('11111111-1111-4111-8111-111111111111', 'msme')`);
    await pool.query(
      `insert into public.businesses (owner_id, name, keywords, active) values ('11111111-1111-4111-8111-111111111111', 'Demo', '{laptop}', true)`,
    );
  });
  afterAll(async () => pool?.end());

  it('fetches GeM listings once a day, then reads each new PDF once', async () => {
    const gem = fakeGem();
    vi.stubGlobal('fetch', gem.fn);

    const first = await runDailyGemFetch(pool, { instanceId: 't1' });
    expect(first.ran).toBe(true);
    expect((first.enrichment as { parsed?: number })?.parsed).toBe(1);
    const t = await pool.query(`select id, end_date, extraction_status, extraction_meta, emd, turnover_req_lakh from public.tenders`);
    expect(t.rows).toHaveLength(1);
    expect(new Date(t.rows[0].end_date).toISOString()).toBe('2030-12-04T05:30:00.000Z'); // 11:00 IST
    expect(t.rows[0].extraction_status).toBe('parsed');
    expect(t.rows[0].extraction_meta.pdf_reader).toBe('gem_bid_reader');
    expect(Number(t.rows[0].emd)).toBe(96000);
    expect(Number(t.rows[0].turnover_req_lakh)).toBe(25);
    const hitsAfterFirst = gem.gemHits().length;

    // same day again: no GeM request at all
    const second = await runDailyGemFetch(pool, { instanceId: 't2' });
    expect(second).toMatchObject({ ran: false, reason: 'already_fetched_today' });
    expect((await gemFetchStatusToday(pool)).okToday).toBe(true);

    // a user opening the tender: no download, no re-reading
    const runParser = vi.fn();
    const details = await getOrParseTenderDetails(pool, t.rows[0].id, { userId: 'u' }, { runParser });
    expect(runParser).not.toHaveBeenCalled();
    expect(Number(details.emd)).toBe(96000);
    expect(gem.gemHits().length).toBe(hitsAfterFirst);

    // run log is what the admin page reads
    const logs = await pool.query(`select job, status, started_at, stats from public.run_logs where job = 'gem-daily-fetch'`);
    expect(logs.rows[0]).toMatchObject({ job: 'gem-daily-fetch', status: 'completed' });

    // admin can force a second fetch on purpose
    const forced = await runDailyGemFetch(pool, { force: true, enrich: false, instanceId: 't3' });
    expect(forced.ran).toBe(true);
  });

  it('a failed fetch is logged and NOT retried the same day', async () => {
    await pool.query(`truncate public.run_logs, public.job_locks`);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('blocked', { status: 403 })));
    await expect(runDailyGemFetch(pool, { instanceId: 'f1', enrich: false })).rejects.toThrow(/CSRF/);
    const status = await gemFetchStatusToday(pool);
    expect(status).toMatchObject({ okToday: false, failedToday: 1 });
    expect(await runDailyGemFetch(pool, { instanceId: 'f2' })).toMatchObject({ ran: false, reason: 'already_attempted_today' });
  });
});

describe('Supabase Storage PDF store', () => {
  it('creates the bucket when missing, then reads back', async () => {
    const { SupabasePdfStore } = await import('../src/services/tenders/pdfCache.js');
    const objects = new Map<string, Uint8Array>();
    let bucket = false;
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer svc');
      if (url.endsWith('/storage/v1/bucket')) { bucket = true; return Response.json({ name: 'tender-pdfs' }); }
      const key = url.split('/object/tender-pdfs/')[1];
      if (init?.method === 'POST') {
        if (!bucket) return Response.json({ error: 'Bucket not found' }, { status: 404 });
        objects.set(key, init.body as Uint8Array);
        return Response.json({ Key: key });
      }
      const o = objects.get(key);
      return o ? new Response(o) : Response.json({ error: 'not found' }, { status: 400 });
    });
    const s = new SupabasePdfStore('https://x.supabase.co', 'svc', 'tender-pdfs', fetcher as unknown as typeof fetch);
    expect(await s.get('gem/1.pdf')).toBeNull();
    await s.put('gem/1.pdf', Buffer.from('%PDF-1.4 test'));
    expect(bucket).toBe(true);
    expect((await s.get('gem/1.pdf'))?.toString()).toBe('%PDF-1.4 test');
  });
});
