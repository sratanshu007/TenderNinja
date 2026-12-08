import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import type { DbClient } from '../src/db/pool.js';

env.DISABLE_REMOTE_GEM_FETCH = 'false';
import { enrichPendingTenders } from '../src/services/tenders/enrichment.js';
import { gemDateToIso } from '../src/services/tenders/gem.js';
import {
  buildFactSummary,
  defaultRunPythonParser,
  getOrParseTenderDetails,
  runBidReader,
  type ParsedPdfDetails,
} from '../src/services/tenders/pdfService.js';
import { parentInfoFromRaw, syncFromScraperService } from '../src/services/tenders/scraperBridge.js';
import { MemoryPdfStore, setPdfStoreForTest } from '../src/services/tenders/pdfCache.js';

const READER_DIR = path.resolve(__dirname, '../../gem_bid_reader');

function samplePdf(kind: 'table' | 'text'): Buffer {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tn-test-'));
  const file = path.join(dir, `${kind}.pdf`);
  execFileSync('python3', ['-c', `from tests.make_samples import ${kind}_pdf; ${kind}_pdf(${JSON.stringify(file)})`], {
    cwd: READER_DIR,
    env: { ...process.env, PYTHONPATH: READER_DIR },
  });
  return readFileSync(file);
}

function pdfResponse(buf: Buffer) {
  return new Response(new Uint8Array(buf), { status: 200, headers: { 'content-type': 'application/pdf' } });
}

/** Records queries; answers selects from a scripted list. */
function fakeDb(answers: Array<{ match: RegExp; rows: unknown[] }> = []) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const db: DbClient = {
    async query(text: string, params?: unknown[]) {
      calls.push({ text, params });
      const a = answers.find((x) => x.match.test(text));
      return { rows: (a?.rows ?? []) as never[], rowCount: a?.rows.length ?? 0, command: '', oid: 0, fields: [] };
    },
  };
  return { db, calls };
}

beforeEach(() => setPdfStoreForTest(new MemoryPdfStore()));
afterEach(() => vi.unstubAllGlobals());

describe('bid document reading (gem_bid_reader)', () => {
  it('runs the python reader on a PDF file', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'tn-test-'));
    execFileSync('python3', ['-c', `from tests.make_samples import table_pdf; table_pdf(${JSON.stringify(path.join(dir, 'b.pdf'))})`], {
      cwd: READER_DIR,
      env: { ...process.env, PYTHONPATH: READER_DIR },
    });
    const out = await runBidReader(['--file', path.join(dir, 'b.pdf')]);
    expect(out.ok).toBe(true);
    expect(out.result?.emd_amount).toBe(96000);
  });

  it('downloads, reads and maps the conditions the app shows', async () => {
    const pdf = samplePdf('table');
    vi.stubGlobal('fetch', vi.fn(async () => pdfResponse(pdf)));
    const r = await defaultRunPythonParser({
      url: 'https://bidplus.gem.gov.in/showbidDocument/10231506',
      fallbackUrl: '',
      title: 'Desktop Computers',
      cachedHash: '',
    });
    expect(r.est_value).toBe(4800000);
    expect(r.emd).toBe(96000);
    expect(r.emd_required).toBe(true);
    expect(r.turnover_req_lakh).toBe(25);
    expect(r.experience_req_years).toBe(3);
    expect(r.mse_exemption).toBe(true);
    expect(r.startup_exemption).toBe(false);
    expect(r.mse_preference).toBe(true);
    expect(r.past_performance_pct).toBe(30);
    expect(r.bid_offer_validity_days).toBe(120);
    expect(r.source_pdf_url).toBe('https://bidplus.gem.gov.in/showbidDocument/10231506');
    expect(r.content_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.summary_en).toContain('EMD');
    expect(r.summary_hi).toContain('अनुभव: 3 वर्ष');
  });

  it('falls back to the parent bid when the RA document is empty', async () => {
    const pdf = samplePdf('text');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (url.endsWith('/111') ? new Response(new Uint8Array(0), { status: 200 }) : pdfResponse(pdf))),
    );
    const r = await defaultRunPythonParser({
      url: 'https://bidplus.gem.gov.in/showbidDocument/111',
      fallbackUrl: 'https://bidplus.gem.gov.in/showbidDocument/222',
      title: 'CCTV',
      cachedHash: '',
    });
    expect(r.from_parent_bid).toBe(true);
    expect(r.turnover_req_lakh).toBe(150);
    expect(r.emd_required).toBe(false);
    expect(r.emd).toBeNull();
  });

  it('reports an unchanged document by hash', async () => {
    const pdf = samplePdf('table');
    vi.stubGlobal('fetch', vi.fn(async () => pdfResponse(pdf)));
    const first = await defaultRunPythonParser({ url: 'https://bidplus.gem.gov.in/showbidDocument/1', fallbackUrl: '', title: 'x', cachedHash: '' });
    const second = await defaultRunPythonParser({
      url: 'https://bidplus.gem.gov.in/showbidDocument/1', fallbackUrl: '', title: 'x', cachedHash: first.content_hash!,
    });
    expect(second.unchanged).toBe(true);
  });

  it('summary never invents values', () => {
    expect(buildFactSummary('Item', {}).en).toBeNull();
    const s = buildFactSummary('Laptop', { emd_required: false, experience_years: 2 });
    expect(s.en).toMatch(/No EMD|EMD: Not required/);
    expect(s.en).not.toContain('turnover');
  });
});

describe('details endpoint logic', () => {
  const tenderRow = {
    id: '6f1c2c1e-1111-4222-8333-944444444444', source: 'GEM', external_id: 'GEM/2026/B/8330528', title: 'Desktop',
    ministry: null, department: null, organisation: null, location: null, quantity: null, end_date: null, corrigendum_at: null,
    link: 'https://bidplus.gem.gov.in/showbidDocument/10231506', doc_url: null, est_value: 100, emd: null,
    turnover_req_lakh: null, experience_req_years: null, mse_exemption: null, startup_exemption: null, mse_preference: null,
    documents: null, summary_hi: null, summary_en: null, extraction_status: 'pending', extraction_meta: {}, raw: {},
  };
  const parsed: ParsedPdfDetails = {
    content_hash: 'h', source_pdf_url: 'https://bidplus.gem.gov.in/showbidDocument/10231506', from_parent_bid: false,
    extraction_method: 'regex', gemini_configured: false, gemini_error: null, est_value: 4800000, emd: 96000, emd_required: true,
    turnover_req_lakh: 25, experience_req_years: 3, mse_exemption: true, startup_exemption: false, mse_preference: true,
    past_performance_pct: 30, bid_offer_validity_days: 120, ra_qualification_rule: null, documents: ['Experience Criteria'],
    summary_hi: 'hi', summary_en: 'en',
  };

  it('stores results and keeps stored values unless forced', async () => {
    const { db, calls } = fakeDb([{ match: /from public\.tenders where id = \$1/, rows: [tenderRow] }]);
    const out = await getOrParseTenderDetails(db, tenderRow.id, { userId: 'u1' }, { runParser: async () => parsed });
    expect(out.est_value).toBe(100); // stored value kept
    expect(out.emd).toBe(96000);
    expect(out.experience_req_years).toBe(3);
    const upd = calls.find((c) => c.text.includes('update public.tenders'));
    expect(upd?.params?.[12]).toBe(false);

    const forced = await getOrParseTenderDetails(db, tenderRow.id, { userId: 'u1', force: true }, { runParser: async () => parsed });
    expect(forced.est_value).toBe(4800000);
    expect(calls.filter((c) => c.text.includes('update public.tenders')).pop()?.params?.[12]).toBe(true);
  });

  it('background enrichment marks failures and retries later', async () => {
    const { db, calls } = fakeDb([
      { match: /coalesce\(extraction_status, 'pending'\)/, rows: [{ id: tenderRow.id }] },
      { match: /from public\.tenders where id = \$1/, rows: [tenderRow] },
    ]);
    const res = await enrichPendingTenders(db, {
      delayMs: 0,
      deps: { runParser: async () => { throw new Error('GeM did not return a PDF'); } },
    });
    expect(res).toEqual({ picked: 1, parsed: 0, failed: 1 });
    expect(calls.some((c) => c.text.includes('enrich_attempts = enrich_attempts + 1'))).toBe(true);
  });
});

describe('scraper bridge', () => {
  it('reads parent bid info from new and old raw formats', () => {
    expect(parentInfoFromRaw({ gem_b_id_parent: '10063247', gem_b_bid_number_parent: 'GEM/2026/B/8185070' })).toEqual({
      parentId: '10063247', parentNo: 'GEM/2026/B/8185070',
    });
    expect(parentInfoFromRaw({ b_id_parent: '[10063247]', b_bid_number_parent: "['GEM/2026/B/8185070']" })).toEqual({
      parentId: '10063247', parentNo: 'GEM/2026/B/8185070',
    });
    expect(parentInfoFromRaw({})).toEqual({ parentId: null, parentNo: null });
  });

  it('starts a scrape, waits for the run, stores only open tenders', async () => {
    const future = new Date(Date.now() + 3 * 86400000).toISOString();
    const past = new Date(Date.now() - 86400000).toISOString();
    let runsPolled = 0;
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/scrape/GEM')) {
        expect(init?.method).toBe('POST');
        return Response.json({ run_id: 7, status: 'running' });
      }
      if (url.includes('/runs')) {
        runsPolled++;
        return Response.json([{ id: 7, status: runsPolled > 1 ? 'completed' : 'running' }]);
      }
      if (url.includes('/tenders')) {
        expect(url).toContain('status=Active');
        return Response.json([
          { portal: 'GEM', tender_id: 'GEM/2026/B/1', title: 'Laptop', closing_date: future, detail_url: 'https://bidplus.gem.gov.in/showbidDocument/9', raw_data: { gem_b_id_parent: '5' } },
          { portal: 'GEM', tender_id: 'GEM/2026/B/2', title: 'Old laptop', closing_date: past },
          { portal: 'GEM', tender_id: 'GEM/2026/B/3', title: null },
        ]);
      }
      return new Response('nope', { status: 404 });
    });
    const { db, calls } = fakeDb([{ match: /insert into public\.tenders/, rows: [{ id: 'x' }] }]);
    const res = await syncFromScraperService(db, ['laptop'], { fetcher, waitMs: 2000, pollMs: 10 });
    expect(res).toEqual({ scraped: 3, stored: 1 });
    expect(runsPolled).toBe(2);
    const ins = calls.find((c) => c.text.includes('insert into public.tenders'));
    expect(ins?.params?.[0]).toBe('GEM/2026/B/1');
    expect(JSON.parse(String(ins?.params?.[15]))).toEqual({ parent_bid_id: '5', parent_bid_number: null });
  });
});

describe('GeM dates', () => {
  it('reads GeM "Z" times as Indian time', () => {
    expect(gemDateToIso('2026-12-04T11:00:00Z')).toBe('2026-12-04T05:30:00.000Z');
    expect(gemDateToIso(null)).toBeNull();
  });
});

describe('GET /api/tenders/:id/details over HTTP', () => {
  it('needs a login token and returns the conditions with one', async () => {
    const { buildApp } = await import('../src/index.js');
    const { signAccessToken } = await import('../src/middleware/auth.js');
    const row = {
      id: '6f1c2c1e-1111-4222-8333-944444444444', source: 'GEM', external_id: 'GEM/2026/B/8330528', title: 'Desktop',
      link: 'https://bidplus.gem.gov.in/showbidDocument/10231506', extraction_meta: {}, raw: {}, documents: null,
    };
    const { db } = fakeDb([
      { match: /from public\.businesses where owner_id/, rows: [{ id: 'b1' }] },
      { match: /from public\.tenders where id = \$1/, rows: [row] },
    ]);
    const pdf = samplePdf('table');
    vi.stubGlobal('fetch', vi.fn(async () => pdfResponse(pdf)));
    const app = await buildApp(db);
    const noToken = await app.inject({ method: 'GET', url: `/api/tenders/${row.id}/details` });
    expect(noToken.statusCode).toBe(401);

    const token = await signAccessToken({ id: 'u1', role: 'msme', sessionId: 's1' });
    const ok = await app.inject({ method: 'GET', url: `/api/tenders/${row.id}/details`, headers: { authorization: `Bearer ${token}` } });
    expect(ok.statusCode).toBe(200);
    const body = ok.json();
    expect(body.emd).toBe(96000);
    expect(body.turnover_req_lakh).toBe(25);
    expect(body.mse_exemption).toBe(true);
    expect(body.pdf_download_path).toMatch(/\/pdf\?uid=u1&exp=\d+&sig=/);

    // the signed link opens the PDF in a browser without a bearer token
    const pdfRes = await app.inject({ method: 'GET', url: body.pdf_download_path });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    await app.close();
  });

  it('serves DB details without hitting GeM when DISABLE_REMOTE_GEM_FETCH=true', async () => {
    const { env } = await import('../src/config/env.js');
    const { buildApp } = await import('../src/index.js');
    const { signAccessToken } = await import('../src/middleware/auth.js');
    const { runDailyGemFetch } = await import('../src/services/tenders/dailyFetch.js');
    const prevFlag = env.DISABLE_REMOTE_GEM_FETCH;
    const prevSupa = env.SUPABASE_URL;
    env.DISABLE_REMOTE_GEM_FETCH = 'true';
    env.SUPABASE_URL = '';
    try {
      const row = {
        id: '6f1c2c1e-2222-4222-8333-944444444444',
        source: 'GEM',
        external_id: 'GEM/2026/B/9809663',
        title: 'CARTRIDGE FILTER, Ultra Filter',
        link: 'https://bidplus.gem.gov.in/showbidDocument/9809663',
        extraction_status: 'pending',
        extraction_meta: {},
        raw: {},
        documents: null,
      };
      const { db } = fakeDb([
        { match: /from public\.businesses where owner_id/, rows: [{ id: 'b1' }] },
        { match: /from public\.tenders where id = \$1/, rows: [row] },
        { match: /delete from public\.tenders/, rows: [] },
      ]);
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);

      const app = await buildApp(db);
      const token = await signAccessToken({ id: 'u1', role: 'msme', sessionId: 's1' });
      const res = await app.inject({
        method: 'GET',
        url: `/api/tenders/${row.id}/details`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.external_id).toBe('GEM/2026/B/9809663');
      expect(body.pdf_download_path).toBeNull();
      expect(body.extraction_meta.remote_fetch_disabled).toBe(true);
      expect(fetchSpy).not.toHaveBeenCalled();

      const daily = await runDailyGemFetch(db);
      expect(daily).toEqual({ ran: false, reason: 'remote_gem_fetch_disabled' });
      expect(fetchSpy).not.toHaveBeenCalled();
      await app.close();
    } finally {
      env.DISABLE_REMOTE_GEM_FETCH = prevFlag;
      env.SUPABASE_URL = prevSupa;
    }
  });

  it('PATCH /api/businesses/:id accepts string numbers from Postgres numeric columns', async () => {
    const { buildApp } = await import('../src/index.js');
    const { signAccessToken } = await import('../src/middleware/auth.js');
    const bizId = '53b5097e-42dc-4405-9a35-d9f0159d340a';
    const { db } = fakeDb([
      {
        match: /select keywords, keyword_swaps from public\.businesses/i,
        rows: [{ keywords: ['Security Manpower Service (Version 2.0)'], keyword_swaps: {} }],
      },
      {
        match: /update public\.businesses/i,
        rows: [{ id: bizId, name: 'Test Firm', turnover_lakh: 300, experience_years: 2, max_value_lakh: 50 }],
      },
    ]);
    const app = await buildApp(db);
    const token = await signAccessToken({ id: 'u1', role: 'msme', sessionId: 's1' });
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/businesses/${bizId}`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: 'Test Firm',
        turnover_lakh: '300',
        experience_years: '2',
        max_value_lakh: '50',
        keywords: ['Security Manpower Service (Version 2.0)'],
        certifications: ['ISO 9001:2015'],
        past_orders: [{ buyer: 'State Govt.', item: '1 - 5 Orders', year: 2026, value_lakh: 0 }],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().item.id).toBe(bizId);
    await app.close();
  });

  it('uses OpenAI gpt-4o-mini first for PDF extraction when OPENAI_API_KEY is set', async () => {
    const { extractTenderPdfWithGemini } = await import('../src/services/ai/gemini.js');
    const prevKey = env.OPENAI_API_KEY;
    const prevModel = env.OPENAI_MODEL;
    env.OPENAI_API_KEY = 'sk-test-openai-key';
    env.OPENAI_MODEL = 'gpt-4o-mini';
    try {
      const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
      vi.stubGlobal('fetch', vi.fn(async (url: unknown, init?: RequestInit) => {
        calls.push({ url: String(url), body: JSON.parse(String(init?.body || '{}')) });
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    est_value_rs: 500000,
                    emd_rs: 10000,
                    turnover_req_lakh: 12,
                    experience_req_years: 2,
                    mse_exemption: true,
                    startup_exemption: false,
                    mse_preference: true,
                    documents: ['PAN Card', 'GST Certificate'],
                    summary_hi: '• टेस्ट सारांश',
                    summary_en: '• Test summary',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }));

      const out = await extractTenderPdfWithGemini('Laptop Bid', 'sample', Buffer.from('%PDF-test').toString('base64'));
      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe('https://api.openai.com/v1/chat/completions');
      expect(calls[0].body.model).toBe('gpt-4o-mini');
      expect(out.est_value_rs).toBe(500000);
      expect(out.emd_rs).toBe(10000);
      expect(out.mse_exemption).toBe(true);
    } finally {
      env.OPENAI_API_KEY = prevKey;
      env.OPENAI_MODEL = prevModel;
    }
  });
});
