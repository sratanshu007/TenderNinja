import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { env } from '../../config/env.js';
import type { DbClient } from '../../db/pool.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../..');
const SCRAPER_DIR = path.join(REPO_ROOT, 'gem_up_etender_scraper');
const SCRAPER_PYTHON = [
  path.join(SCRAPER_DIR, '.venv', 'bin', 'python'),
  path.join(SCRAPER_DIR, '.venv', 'Scripts', 'python.exe'),
].find((p) => existsSync(p));

export interface ScraperTenderRow {
  portal?: string;
  tender_id?: string;
  title?: string | null;
  description?: string | null;
  department?: string | null;
  ministry?: string | null;
  location?: string | null;
  quantity?: number | null;
  estimated_value?: number | null;
  emd?: string | null;
  closing_date?: string | null;
  published_date?: string | null;
  status?: string | null;
  detail_url?: string | null;
  attachment_urls?: string[] | null;
  raw_data?: Record<string, unknown> | null;
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

function parseEmdNum(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[,₹\s]/g, '');
  const m = cleaned.match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

/** Scraper raw values may be "10063247", "[10063247]" or "['GEM/2026/B/1']" (older runs). */
function rawFirst(raw: Record<string, unknown>, ...keys: string[]): string | null {
  for (const k of keys) {
    const v = raw[k];
    if (v == null || v === '') continue;
    const s = (Array.isArray(v) ? String(v[0] ?? '') : String(v)).replace(/^[\s[\]'"]+|[\s[\]'"]+$/g, '').split(/['"],\s*['"]/)[0];
    if (s) return s;
  }
  return null;
}

export function parentInfoFromRaw(raw: Record<string, unknown>) {
  const parentId = rawFirst(raw, 'gem_b_id_parent', 'b_id_parent');
  const parentNo = rawFirst(raw, 'gem_b_bid_number_parent', 'b_bid_number_parent');
  return {
    parentId: parentId && /^\d+$/.test(parentId) ? parentId : null,
    parentNo: parentNo && /^GEM\/\d{4}\/[BR]\/\d+$/i.test(parentNo) ? parentNo.toUpperCase() : null,
  };
}

async function fetchJson<T>(fetcher: FetchLike, url: string, init: RequestInit, timeoutMs: number): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetcher(url, { ...init, signal: ctrl.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Asks the scraper service (gem_up_etender_scraper, FastAPI) for fresh GeM tenders and stores the open ones.
 * The scraper only collects listings; reading bid documents is done separately by bid_reader.
 */
export async function syncFromScraperService(
  db: DbClient,
  keywords: string[],
  opts: { fetcher?: FetchLike; waitMs?: number; pollMs?: number; maxKeywords?: number; maxPages?: number; preferCli?: boolean; maxMinutes?: number; headless?: boolean } = {},
): Promise<{ scraped: number; stored: number }> {
  const kws = keywords.map((k) => k.trim()).filter(Boolean).slice(0, opts.maxKeywords ?? 5);
  if (!kws.length) return { scraped: 0, stored: 0 };

  const fetcher = opts.fetcher ?? fetch;
  const maxMinutes = opts.maxMinutes ?? env.GEM_FETCH_WINDOW_MINUTES; // the scraper stops itself after this long
  const waitMs = opts.waitMs ?? maxMinutes * 60_000;
  const pollMs = opts.pollMs ?? 2_000;
  const maxPages = Math.max(1, Math.min(opts.maxPages ?? 3, 10));
  const kwParam = kws.join(',');
  const headers: Record<string, string> = {};
  if (env.SCRAPER_API_KEY) headers['x-api-key'] = env.SCRAPER_API_KEY;
  const baseUrl = env.SCRAPER_URL.replace(/\/$/, '');

  let scraperReachable = false;
  let scrapedRows: ScraperTenderRow[] = [];

  if (!opts.preferCli) {
    // 1. Start a scrape. The service answers at once with a run_id and works in the background.
    const started = await fetchJson<{ run_id?: number }>(
      fetcher,
      `${baseUrl}/scrape/GEM?keywords=${encodeURIComponent(kwParam)}&max_pages=${maxPages}&max_minutes=${maxMinutes}&headless=true`,
      { method: 'POST', headers },
      10_000,
    );
    scraperReachable = Boolean(started);

    // 2. Wait (bounded) for that run to finish, so the rows we read below include it.
    if (started?.run_id != null) {
      const deadline = Date.now() + waitMs;
      while (Date.now() < deadline) {
        await sleep(pollMs);
        const runs = await fetchJson<Array<{ id: number; status: string }>>(fetcher, `${baseUrl}/runs?limit=20`, { headers }, 8_000);
        const run = runs?.find((r) => r.id === started.run_id);
        if (!run || run.status !== 'running') break;
      }
    }

    // 3. Read the open tenders (the service sorts newest-scraped first).
    const rows = await fetchJson<ScraperTenderRow[]>(
      fetcher,
      `${baseUrl}/tenders?portal=GEM&status=Active&limit=500`,
      { headers },
      15_000,
    );
    if (rows) scraperReachable = true;
    scrapedRows = Array.isArray(rows) ? rows : [];
  }

  if (!scraperReachable && SCRAPER_PYTHON) {
    // Service not running (or preferCli mode): run the scraper CLI once and import its JSON directly
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'tn-scrape-'));
    const dumpPath = path.join(tmpDir, 'tenders.json');
    const scraperEnv = { ...process.env };
    // Never let backend/.env's DATABASE_URL override gem_up_etender_scraper/.env's own DB
    delete scraperEnv.DATABASE_URL;
    delete scraperEnv.API_KEY;
    delete scraperEnv.PORT;
    try {
      await execFileAsync(
        SCRAPER_PYTHON,
        [
          '-m', 'app.cli', 'GEM',
          '--keywords', kwParam,
          '--max-pages', String(maxPages),
          '--max-minutes', String(maxMinutes),
          opts.headless === false ? '--no-headless' : '--headless',
          '--purge-closed',
          '--dump-json', dumpPath,
        ],
        { cwd: SCRAPER_DIR, env: scraperEnv, timeout: (maxMinutes + 2) * 60_000, maxBuffer: 10 * 1024 * 1024 },
      ).catch((err: { message?: string; stderr?: string }) => {
        const detail = (err.stderr || err.message || '').trim().slice(-400);
        console.warn(`[scraper-cli] exited with error: ${detail}`);
      });
      if (existsSync(dumpPath)) {
        const raw = await readFile(dumpPath, 'utf8').catch(() => '[]');
        const parsed = JSON.parse(raw) as ScraperTenderRow[];
        if (Array.isArray(parsed)) scrapedRows = parsed;
      }
    } finally {
      await rm(tmpDir, { recursive: true, force: true }).catch(() => null);
    }
  }

  const stored = await storeScraperRows(db, scrapedRows, kws);
  return { scraped: scrapedRows.length, stored };
}

export async function storeScraperRows(db: DbClient, rows: ScraperTenderRow[], kws: string[]): Promise<number> {
  let stored = 0;
  for (const r of rows) {
    if (!r.tender_id || !r.title) continue;
    if ((r.portal ?? 'GEM').toUpperCase() !== 'GEM') continue;
    if (r.closing_date && new Date(r.closing_date).getTime() < Date.now()) continue;
    const raw = (r.raw_data ?? {}) as Record<string, unknown>;
    const { parentId, parentNo } = parentInfoFromRaw(raw);
    const meta = parentId ? { parent_bid_id: parentId, parent_bid_number: parentNo } : null;
    const docUrl = (Array.isArray(r.attachment_urls) && r.attachment_urls[0]) || r.detail_url || null;
    const hay = `${r.title} ${r.description ?? ''} ${r.department ?? ''}`.toLowerCase();
    const hits = kws.filter((k) => hay.includes(k.toLowerCase()));

    const up = await db.query<{ id: string }>(
      `insert into public.tenders
         (source, external_id, title, ministry, department, location, quantity, start_date, end_date,
          est_value, emd, link, doc_url, summary_en, keywords_hit, raw, extraction_meta)
       values ('GEM', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
       on conflict (source, external_id) do update
         set end_date = coalesce(excluded.end_date, public.tenders.end_date),
             start_date = coalesce(public.tenders.start_date, excluded.start_date),
             ministry = coalesce(public.tenders.ministry, excluded.ministry),
             department = coalesce(public.tenders.department, excluded.department),
             est_value = coalesce(public.tenders.est_value, excluded.est_value),
             emd = coalesce(public.tenders.emd, excluded.emd),
             extraction_meta = coalesce(public.tenders.extraction_meta, excluded.extraction_meta),
             keywords_hit = (
               select array(select distinct unnest(public.tenders.keywords_hit || excluded.keywords_hit))
             )
       returning id`,
      [
        r.tender_id,
        r.title,
        r.ministry ?? null,
        r.department ?? null,
        r.location ?? null,
        r.quantity != null ? String(r.quantity) : null,
        r.published_date ?? null,
        r.closing_date ?? null,
        r.estimated_value ?? null,
        parseEmdNum(r.emd),
        r.detail_url ?? docUrl ?? 'https://bidplus.gem.gov.in/all-bids',
        docUrl,
        r.description ?? null,
        hits, // only keywords really found in the tender text; never tag a tender with every keyword
        JSON.stringify(raw),
        meta ? JSON.stringify(meta) : null,
      ],
    );
    if (up.rows[0]) stored++;
  }
  return stored;
}
