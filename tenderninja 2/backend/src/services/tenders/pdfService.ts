import { execFile } from 'node:child_process';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { DbClient } from '../../db/pool.js';
import { env, isRemoteGemFetchDisabled } from '../../config/env.js';
import type { AuthUser } from '../../middleware/auth.js';
import { extractTenderPdfWithGemini } from '../ai/gemini.js';
import { emptyKey, getPdfStore, pdfKey } from './pdfCache.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../..');
// Bid documents are read by gem_bid_reader (kept separate from the scraper)
const BID_READER_DIR = env.BID_READER_DIR || path.join(REPO_ROOT, 'gem_bid_reader');
const BID_READER_PYTHON =
  env.BID_READER_PYTHON ||
  [path.join(BID_READER_DIR, '.venv', 'bin', 'python'), path.join(BID_READER_DIR, '.venv', 'Scripts', 'python.exe')].find((p) =>
    existsSync(p),
  ) ||
  (process.platform === 'win32' ? 'python' : 'python3');

const GEM_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const MAX_PDF_BYTES = 15 * 1024 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PdfFetchResult {
  buffer: Buffer;
  usedBidId: string;
  fromParentBid: boolean;
  sourcePdfUrl: string;
  contentType: string;
  /** true when served from the PDF cache (no GeM request made) */
  fromCache?: boolean;
}

export interface ParsedPdfDetails {
  unchanged?: boolean;
  content_hash?: string;
  source_pdf_url: string;
  from_parent_bid: boolean;
  extraction_method: 'regex' | 'regex+gemini' | 'cached';
  gemini_configured: boolean;
  gemini_error: string | null;
  est_value: number | null;
  emd: number | null;
  emd_required: boolean | null;
  turnover_req_lakh: number | null;
  experience_req_years: number | null;
  mse_exemption: boolean | null;
  startup_exemption: boolean | null;
  mse_preference: boolean | null;
  past_performance_pct: number | null;
  bid_offer_validity_days: number | null;
  ra_qualification_rule: string | null;
  documents: string[];
  summary_hi: string | null;
  summary_en: string | null;
}

export interface TenderRecord {
  id: string;
  source: string;
  external_id: string;
  title: string;
  ministry: string | null;
  department: string | null;
  organisation: string | null;
  location: string | null;
  quantity: string | null;
  end_date: string | null;
  corrigendum_at: string | null;
  link: string | null;
  doc_url: string | null;
  est_value: number | null;
  emd: number | null;
  turnover_req_lakh: number | null;
  experience_req_years: number | null;
  mse_exemption: boolean | null;
  startup_exemption: boolean | null;
  mse_preference: boolean | null;
  documents: string[] | null;
  summary_hi: string | null;
  summary_en: string | null;
  extraction_status: string | null;
  extraction_meta: Record<string, unknown> | null;
  raw: Record<string, unknown> | null;
}

export interface PdfServiceDeps {
  fetchPdf?: (bidId: string, parentBidId: string | null) => Promise<PdfFetchResult>;
  runParser?: (opts: {
    url: string;
    fallbackUrl: string;
    title: string;
    cachedHash: string;
    metaJson?: string;
  }) => Promise<ParsedPdfDetails>;
  lookupGemParent?: (externalId: string) => Promise<{
    bidId: string | null;
    parentBidId: string | null;
    parentBidNumber: string | null;
  }>;
}

export class PdfHttpError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function validateGeminiStartupConfig(): { configured: boolean } {
  const configured = Boolean(env.OPENAI_API_KEY && env.OPENAI_API_KEY.trim().length > 0);
  if (!configured && env.NODE_ENV !== 'test') {
    console.warn('[startup] OPENAI_API_KEY is not configured; PDF details will use regex extraction only.');
  }
  return { configured };
}

export function createSignedPdfToken(tenderKey: string, userId: string, ttlSeconds = 300): {
  exp: number;
  uid: string;
  sig: string;
} {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${tenderKey}:${userId}:${exp}`;
  const sig = createHmac('sha256', env.JWT_ACCESS_SECRET).update(payload).digest('hex');
  return { exp, uid: userId, sig };
}

export function verifySignedPdfToken(
  tenderKey: string,
  uid: string | undefined,
  expStr: string | undefined,
  sig: string | undefined,
): boolean {
  if (!uid || !expStr || !sig) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = createHmac('sha256', env.JWT_ACCESS_SECRET)
    .update(`${tenderKey}:${uid}:${exp}`)
    .digest('hex');
  if (expected.length !== sig.length) return false;
  return timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(sig, 'utf8'));
}

export function validatePdfBuffer(buf: Buffer, contentType: string, url: string): void {
  if (buf.byteLength === 0) {
    throw new PdfHttpError(422, `Empty PDF response (0 bytes) from ${url}`);
  }
  if (buf.byteLength > MAX_PDF_BYTES) {
    throw new PdfHttpError(413, `PDF exceeds max allowed size (${buf.byteLength} bytes)`);
  }
  const ctype = (contentType || '').toLowerCase();
  const hasPdfSignature = buf.subarray(0, 4).toString('ascii') === '%PDF';
  if (!hasPdfSignature || (ctype && !ctype.includes('pdf') && !ctype.includes('octet-stream'))) {
    throw new PdfHttpError(422, `Invalid PDF document (content-type=${ctype || 'unknown'}, signature=${hasPdfSignature})`);
  }
}

function isUsableRemoteService(rawUrl: string): string | null {
  const base = (rawUrl || '').trim().replace(/\/$/, '');
  if (!base) return null;
  const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost|0\.0\.0\.0)(:|\/|$)/i.test(base);
  if ((env.NODE_ENV === 'production' || env.NODE_ENV === 'test') && isLocal) return null;
  return base;
}

async function fetchGemPdfViaBridge(id: string): Promise<{ buffer: Buffer; url: string } | null> {
  const gemUrl = `https://bidplus.gem.gov.in/showbidDocument/${id}`;
  const readerBase = isUsableRemoteService(env.BID_READER_URL);
  const scraperBase = isUsableRemoteService(env.SCRAPER_URL);

  const candidates: Array<{ endpoint: string; headers: Record<string, string> }> = [];
  if (readerBase) {
    candidates.push({
      endpoint: `${readerBase}/pdf?url=${encodeURIComponent(gemUrl)}`,
      headers: env.BID_READER_API_KEY ? { 'x-api-key': env.BID_READER_API_KEY } : {},
    });
  }
  if (scraperBase) {
    candidates.push({
      endpoint: `${scraperBase}/gem-pdf/${encodeURIComponent(id)}`,
      headers: env.SCRAPER_API_KEY ? { 'x-api-key': env.SCRAPER_API_KEY } : {},
    });
  }

  for (const cand of candidates) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 14000);
    try {
      const res = await fetch(cand.endpoint, { headers: cand.headers, signal: ctrl.signal });
      if (!res.ok) {
        if (res.status === 422) {
          const msg = await res.text().catch(() => '');
          if (/0 bytes/i.test(msg)) throw new PdfHttpError(422, `Empty PDF response (0 bytes) from ${gemUrl}`);
        }
        continue;
      }
      const ctype = res.headers.get('content-type') || '';
      const buf = Buffer.from(await res.arrayBuffer());
      validatePdfBuffer(buf, ctype, gemUrl);
      return { buffer: buf, url: gemUrl };
    } catch (err) {
      if (err instanceof PdfHttpError && err.statusCode === 422) throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function downloadGemPdf(id: string): Promise<{ buffer: Buffer; url: string }> {
  const url = `https://bidplus.gem.gov.in/showbidDocument/${id}`;
  if (isUsableRemoteService(env.BID_READER_URL)) {
    const bridged = await fetchGemPdfViaBridge(id);
    if (bridged) return bridged;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': GEM_UA }, signal: ctrl.signal });
    if (!res.ok) {
      throw new PdfHttpError(502, `Upstream GeM returned HTTP ${res.status} for bid ${id}`);
    }
    const ctype = res.headers.get('content-type') || '';
    const buf = Buffer.from(await res.arrayBuffer());
    validatePdfBuffer(buf, ctype, url);
    return { buffer: buf, url };
  } catch (err) {
    const primaryErr =
      (err as Error)?.name === 'AbortError'
        ? new PdfHttpError(504, `GeM bid document ${id} timed out from server — open bid PDF directly on GeM.`)
        : (err as Error);
    if (primaryErr instanceof PdfHttpError && primaryErr.statusCode === 422 && /0 bytes/i.test(primaryErr.message)) {
      throw primaryErr;
    }
    const bridged = await fetchGemPdfViaBridge(id).catch(() => null);
    if (bridged) return bridged;
    throw primaryErr;
  } finally {
    clearTimeout(timer);
  }
}

// one download per bid even if several requests ask at the same moment
const inflight = new Map<string, Promise<{ buffer: Buffer; url: string }>>();

/**
 * Returns the bid PDF, falling back to the parent bid (RAs often have an empty document).
 * Each PDF is downloaded from GeM only once; after that it comes from the PDF cache.
 */
export async function defaultFetchPdfWithFallback(
  bidId: string,
  parentBidId: string | null,
): Promise<PdfFetchResult> {
  const candidates: Array<{ id: string; fromParent: boolean }> = [];
  if (bidId) candidates.push({ id: bidId, fromParent: false });
  if (parentBidId && parentBidId !== bidId) candidates.push({ id: parentBidId, fromParent: true });

  const store = getPdfStore();
  let lastError: Error | null = null;
  for (const cand of candidates) {
    const url = `https://bidplus.gem.gov.in/showbidDocument/${cand.id}`;
    const cached = await store.get(pdfKey(cand.id)).catch(() => null);
    if (cached && cached.subarray(0, 4).toString('ascii') === '%PDF') {
      return { buffer: cached, usedBidId: cand.id, fromParentBid: cand.fromParent, sourcePdfUrl: url, contentType: 'application/pdf', fromCache: true };
    }
    if (await store.get(emptyKey(cand.id)).catch(() => null)) {
      lastError = new PdfHttpError(422, `GeM document for bid ${cand.id} is empty (cached result)`);
      continue;
    }
    if (isRemoteGemFetchDisabled()) {
      lastError = new PdfHttpError(503, 'PDF not cached yet — open bid PDF directly on GeM.');
      continue;
    }
    try {
      if (env.GEM_PROXY_URL || process.env.PREFER_BID_READER_DOWNLOAD === '1') {
        throw new PdfHttpError(502, 'Using bid_reader session download');
      }
      let job = inflight.get(cand.id);
      if (!job) {
        job = downloadGemPdf(cand.id).finally(() => inflight.delete(cand.id));
        inflight.set(cand.id, job);
      }
      const { buffer } = await job;
      await store.put(pdfKey(cand.id), buffer).catch((e) => console.warn(`[pdf-cache] could not save ${cand.id}: ${(e as Error).message}`));
      return { buffer, usedBidId: cand.id, fromParentBid: cand.fromParent, sourcePdfUrl: url, contentType: 'application/pdf', fromCache: false };
    } catch (err) {
      lastError = err as Error;
      // remember documents that are really empty (not blocks or network errors)
      if (/0 bytes/.test(lastError.message)) {
        await store.put(emptyKey(cand.id), Buffer.from('empty'), 'text/plain').catch(() => null);
      }
    }
  }

  if (lastError instanceof PdfHttpError) throw lastError;
  throw new PdfHttpError(502, lastError?.message || 'Failed to fetch PDF from GeM');
}

export async function defaultLookupGemParent(externalId: string): Promise<{
  bidId: string | null;
  parentBidId: string | null;
  parentBidNumber: string | null;
}> {
  const initRes = await fetch('https://bidplus.gem.gov.in/all-bids', {
    headers: { 'User-Agent': GEM_UA },
    signal: AbortSignal.timeout(5000),
  });
  const html = await initRes.text();
  const cookies = (initRes.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const csrf =
    (html.match(/name=["']csrf_bd_gem_nk["'][^>]*value=["']([^"']+)/i) ||
      html.match(/value=["']([^"']+)["'][^>]*name=["']csrf_bd_gem_nk/i) || [])[1] ||
    (cookies.match(/csrf_gem_cookie=([^;]+)/) || [])[1] ||
    '';
  if (!csrf) return { bidId: null, parentBidId: null, parentBidNumber: null };

  const payload = {
    page: 1,
    param: { searchBid: externalId, searchType: 'fullText' },
    filter: { bidStatusType: 'ongoing_bids', byType: 'all', highBidValue: '', byEndDate: { from: '', to: '' }, sort: 'Bid-Start-Date-Latest' },
  };
  const body = 'payload=' + encodeURIComponent(JSON.stringify(payload)) + '&csrf_bd_gem_nk=' + encodeURIComponent(csrf);
  const res = await fetch('https://bidplus.gem.gov.in/all-bids-data', {
    method: 'POST',
    headers: {
      'User-Agent': GEM_UA,
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: 'https://bidplus.gem.gov.in/all-bids',
      Cookie: cookies,
    },
    body,
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return { bidId: null, parentBidId: null, parentBidNumber: null };
  const data = (await res.json()) as { response?: { response?: { docs?: Record<string, unknown>[] } } };
  const doc = (data?.response?.response?.docs ?? []).find((d) => {
    const bn = Array.isArray(d.b_bid_number) ? d.b_bid_number[0] : d.b_bid_number;
    return String(bn || '').trim().toUpperCase() === externalId.trim().toUpperCase();
  });
  if (!doc) return { bidId: null, parentBidId: null, parentBidNumber: null };
  const first = (v: unknown) => {
    const x = Array.isArray(v) ? v[0] : v;
    return x == null ? null : String(x).trim() || null;
  };
  return {
    bidId: first(doc.b_id),
    parentBidId: first(doc.b_id_parent),
    parentBidNumber: first(doc.b_bid_number_parent),
  };
}

/** Fields as returned by gem_bid_reader (python -m bid_reader.cli_parse). */
export interface BidReaderResult {
  estimated_value?: number | null;
  emd_required?: boolean | null;
  emd_amount?: number | null;
  turnover_required?: number | null;
  experience_years?: number | null;
  mse_exemption?: boolean | null;
  startup_exemption?: boolean | null;
  mse_preference?: boolean | null;
  past_performance_percent?: number | null;
  bid_offer_validity_days?: number | null;
  ra_qualification_rule?: string | null;
  documents?: string[];
  item_category?: string | null;
  total_quantity?: number | null;
  department?: string | null;
  ministry?: string | null;
  bid_end?: string | null;
  type_of_bid?: string | null;
  fields_found?: number;
  [k: string]: unknown;
}

type ReaderOut = { ok: boolean; result?: BidReaderResult; error?: string; source_url?: string | null; content_hash?: string };

export async function runBidReader(args: string[], timeoutMs = 60000): Promise<ReaderOut> {
  if (!existsSync(path.join(BID_READER_DIR, 'bid_reader', 'cli_parse.py'))) {
    throw new Error(`gem_bid_reader not found at ${BID_READER_DIR}`);
  }
  let stdout = '';
  try {
    const out = await execFileAsync(BID_READER_PYTHON, ['-m', 'bid_reader.cli_parse', ...args], {
      cwd: BID_READER_DIR,
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
      env: {
        ...process.env,
        PYTHONPATH: BID_READER_DIR,
        PYTHONIOENCODING: 'utf-8',
        ...(env.GEM_PROXY_URL ? { GEM_PROXY_URL: env.GEM_PROXY_URL } : {}),
      },
    });
    stdout = out.stdout;
  } catch (err) {
    // exit code 2 still prints a JSON error on stdout
    stdout = (err as { stdout?: string }).stdout || '';
    if (!stdout.trim()) {
      throw new Error(`bid_reader failed to run (${BID_READER_PYTHON}): ${(err as Error).message.slice(0, 300)}`);
    }
  }
  const line = stdout.trim().split(/\r?\n/).pop() || '{}';
  return JSON.parse(line) as ReaderOut;
}

const fmtRs = (n: number | null | undefined) =>
  n == null ? null : n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(2)} lakh` : `₹${Math.round(n).toLocaleString('en-IN')}`;

/** Plain summary from the extracted values (used when Gemini is off or gives none). Never guesses. */
export function buildFactSummary(title: string, r: BidReaderResult): { en: string | null; hi: string | null } {
  const en: string[] = [];
  const hi: string[] = [];
  const yn = (v: boolean | null | undefined, y: string, n: string) => (v == null ? null : v ? y : n);
  const cleanItem = (r.item_category || title || '').replace(/\s+,/g, ',').replace(/\s{2,}/g, ' ').trim();
  if (cleanItem) { en.push(`• Item: ${cleanItem}`); hi.push(`• सामान/सेवा: ${cleanItem}`); }
  if (r.total_quantity != null) {
    const qty = Number(r.total_quantity).toLocaleString('en-IN');
    en.push(`• Quantity: ${qty}`);
    hi.push(`• मात्रा: ${qty}`);
  }
  if (r.department) { en.push(`• Buyer: ${r.department}`); hi.push(`• खरीदार: ${r.department}`); }
  if (r.estimated_value != null) { en.push(`• Estimated Value: ${fmtRs(r.estimated_value)}`); hi.push(`• अनुमानित मूल्य: ${fmtRs(r.estimated_value)}`); }
  const emdEn = r.emd_amount ? `EMD: ${fmtRs(r.emd_amount)}` : yn(r.emd_required, 'EMD: Required', 'EMD: Not required');
  const emdHi = r.emd_amount ? `EMD: ${fmtRs(r.emd_amount)}` : yn(r.emd_required, 'EMD: आवश्यक', 'EMD: आवश्यक नहीं');
  if (emdEn && emdHi) { en.push(`• ${emdEn}`); hi.push(`• ${emdHi}`); }
  if (r.turnover_required != null) { en.push(`• Min. Turnover: ${fmtRs(r.turnover_required)}`); hi.push(`• न्यूनतम टर्नओवर: ${fmtRs(r.turnover_required)}`); }
  if (r.experience_years != null) { en.push(`• Experience: ${r.experience_years} year(s)`); hi.push(`• अनुभव: ${r.experience_years} वर्ष`); }
  const mse = yn(r.mse_exemption, 'MSE exempted from experience/turnover', 'No MSE exemption');
  const mseHi = yn(r.mse_exemption, 'MSE को अनुभव/टर्नओवर में छूट', 'MSE छूट नहीं');
  if (mse && mseHi) { en.push(`• ${mse}`); hi.push(`• ${mseHi}`); }
  const st = yn(r.startup_exemption, 'Startups exempted', 'No startup exemption');
  const stHi = yn(r.startup_exemption, 'स्टार्टअप को छूट', 'स्टार्टअप छूट नहीं');
  if (st && stHi) { en.push(`• ${st}`); hi.push(`• ${stHi}`); }
  if (r.bid_end) { en.push(`• Bid Closes: ${r.bid_end}`); hi.push(`• बिड बंद: ${r.bid_end}`); }
  if (en.length <= 1) return { en: null, hi: null };
  return { en: ['📋 GeM bid summary', ...en].join('\n'), hi: ['📋 GeM बिड सारांश', ...hi].join('\n') };
}

const CORE_FIELDS: Array<keyof BidReaderResult> = [
  'estimated_value', 'emd_required', 'turnover_required', 'experience_years', 'mse_exemption', 'startup_exemption',
];

export async function defaultRunPythonParser(opts: {
  url: string;
  fallbackUrl: string;
  title: string;
  cachedHash: string;
  metaJson?: string;
}): Promise<ParsedPdfDetails> {
  const primaryId = opts.url.match(/showbidDocument\/(\d+)/)?.[1] || '';
  const parentId = opts.fallbackUrl.match(/showbidDocument\/(\d+)/)?.[1] || null;

  // 1. Download (Node first; if GeM refuses it, bid_reader retries with a browser session)
  let pdf: PdfFetchResult | null = null;
  let downloadError: Error | null = null;
  try {
    pdf = await defaultFetchPdfWithFallback(primaryId, parentId);
  } catch (err) {
    downloadError = err as Error;
  }

  let reader: ReaderOut;
  let sourceUrl: string;
  let fromParent: boolean;
  let hash: string;
  let pdfBuffer: Buffer | null = null;

  if (pdf) {
    hash = createHash('sha256').update(pdf.buffer).digest('hex');
    sourceUrl = pdf.sourcePdfUrl;
    fromParent = pdf.fromParentBid;
    pdfBuffer = pdf.buffer;
    if (opts.cachedHash && opts.cachedHash === hash) {
      return { ...emptyParsed(sourceUrl, fromParent), unchanged: true, content_hash: hash, extraction_method: 'cached' };
    }
    const dir = await mkdtemp(path.join(os.tmpdir(), 'tn-bid-'));
    const file = path.join(dir, 'bid.pdf');
    try {
      await writeFile(file, pdf.buffer);
      reader = await runBidReader(['--file', file]);
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => null);
    }
  } else {
    if (
      downloadError instanceof PdfHttpError &&
      ((downloadError.statusCode === 422 && /0 bytes|cached result/i.test(downloadError.message)) ||
        (downloadError.statusCode === 504 && !env.GEM_PROXY_URL))
    ) {
      throw downloadError;
    }
    const dir = await mkdtemp(path.join(os.tmpdir(), 'tn-bid-'));
    const saved = path.join(dir, 'bid.pdf');
    const args = ['--url', opts.url, '--save-to', saved];
    if (opts.fallbackUrl) args.push('--fallback-url', opts.fallbackUrl);
    try {
      reader = await runBidReader(args, 15000);
      const usedId = (reader.source_url || '').match(/showbidDocument\/(\d+)/)?.[1];
      if (reader.ok && usedId) {
        const buf = await readFile(saved).catch(() => null);
        if (buf) {
          pdfBuffer = buf;
          await getPdfStore().put(pdfKey(usedId), buf).catch(() => null);
        }
      }
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => null);
    }
    if (!reader.ok) {
      throw new PdfHttpError(
        downloadError instanceof PdfHttpError ? downloadError.statusCode : 502,
        `${downloadError?.message ?? 'Download failed'}; bid_reader: ${reader.error ?? 'failed'}`,
      );
    }
    sourceUrl = reader.source_url || opts.url;
    fromParent = Boolean(opts.fallbackUrl && sourceUrl === opts.fallbackUrl);
    hash = reader.content_hash || '';
    if (opts.cachedHash && hash && opts.cachedHash === hash) {
      return { ...emptyParsed(sourceUrl, fromParent), unchanged: true, content_hash: hash, extraction_method: 'cached' };
    }
  }

  if (!reader.ok || !reader.result) {
    throw new PdfHttpError(422, reader.error || 'Could not read the bid document');
  }
  const r = reader.result;

  // 2. Gemini (optional) only fills what the document reader could not find, plus the summary
  let geminiError: string | null = env.OPENAI_API_KEY ? null : 'OPENAI_API_KEY is not configured';
  let usedGemini = false;
  let gem: Awaited<ReturnType<typeof extractTenderPdfWithGemini>> = {};
  const missing = CORE_FIELDS.filter((k) => r[k] == null).length;
  if (env.OPENAI_API_KEY && pdfBuffer && pdfBuffer.length <= 8 * 1024 * 1024) {
    try {
      gem = await extractTenderPdfWithGemini(opts.title, '', pdfBuffer.toString('base64'));
      usedGemini = true;
    } catch (err) {
      geminiError = (err as Error).message;
    }
  }
  const pick = <T>(a: T | null | undefined, b: T | null | undefined): T | null => (a !== null && a !== undefined ? a : (b ?? null));
  const turnoverLakh = r.turnover_required != null ? Math.round((r.turnover_required / 1e5) * 100) / 100 : null;
  const facts = buildFactSummary(opts.title, r);
  const emd = pick(r.emd_amount, gem.emd_rs);

  return {
    content_hash: hash,
    source_pdf_url: sourceUrl,
    from_parent_bid: fromParent,
    extraction_method: usedGemini && missing > 0 ? 'regex+gemini' : 'regex',
    gemini_configured: Boolean(env.OPENAI_API_KEY),
    gemini_error: geminiError,
    est_value: pick(r.estimated_value, gem.est_value_rs),
    emd,
    emd_required: r.emd_required ?? (emd != null ? emd > 0 : null),
    turnover_req_lakh: pick(turnoverLakh, gem.turnover_req_lakh),
    experience_req_years: pick(r.experience_years, gem.experience_req_years),
    mse_exemption: pick(r.mse_exemption, gem.mse_exemption),
    startup_exemption: pick(r.startup_exemption, gem.startup_exemption),
    mse_preference: pick(r.mse_preference, gem.mse_preference),
    past_performance_pct: r.past_performance_percent ?? null,
    bid_offer_validity_days: r.bid_offer_validity_days ?? null,
    ra_qualification_rule: r.ra_qualification_rule ?? null,
    documents: cleanDocumentList(r.documents?.length ? r.documents : gem.documents),
    summary_hi: gem.summary_hi || facts.hi,
    summary_en: gem.summary_en || facts.en,
  };
}

function cleanDocumentList(docs: unknown): string[] {
  if (!Array.isArray(docs)) return [];
  const out: string[] = [];
  for (const item of docs) {
    if (typeof item !== 'string') continue;
    const cleaned = item
      .replace(/\(cid:\d+\)/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[./\-\s:]+|[./\-\s:]+$/g, '');
    if (
      cleaned.length <= 2 ||
      /do you want to show documents uploaded by bidders/i.test(cleaned) ||
      item.trim().endsWith('?')
    ) {
      continue;
    }
    if (!out.includes(cleaned)) out.push(cleaned);
  }
  return out;
}

function emptyParsed(sourceUrl: string, fromParent: boolean): ParsedPdfDetails {
  return {
    source_pdf_url: sourceUrl,
    from_parent_bid: fromParent,
    extraction_method: 'regex',
    gemini_configured: Boolean(env.OPENAI_API_KEY),
    gemini_error: null,
    est_value: null,
    emd: null,
    emd_required: null,
    turnover_req_lakh: null,
    experience_req_years: null,
    mse_exemption: null,
    startup_exemption: null,
    mse_preference: null,
    past_performance_pct: null,
    bid_offer_validity_days: null,
    ra_qualification_rule: null,
    documents: [],
    summary_hi: null,
    summary_en: null,
  };
}

export async function assertUserAuthorizedForTenders(db: DbClient, user: AuthUser): Promise<void> {
  if (user.role === 'admin') return;
  const biz = await db.query<{ id: string }>(
    `select id from public.businesses where owner_id = $1 or user_id = $1 limit 1`,
    [user.id],
  );
  if (!biz.rows[0]) {
    throw new PdfHttpError(403, 'Forbidden: active business profile required to access tender documents');
  }
}

export async function findTenderByIdOrExternal(db: DbClient, idParam: string): Promise<TenderRecord | null> {
  const byUuid = UUID_RE.test(idParam);
  const res = await db.query<TenderRecord>(
    byUuid
      ? `select id, source, external_id, title, ministry, department, organisation,
                location, quantity, end_date, corrigendum_at, link, doc_url, est_value, emd,
                turnover_req_lakh, experience_req_years, mse_exemption, startup_exemption,
                mse_preference, documents, summary_hi, summary_en,
                extraction_status, extraction_meta, raw
         from public.tenders where id = $1 limit 1`
      : `select id, source, external_id, title, ministry, department, organisation,
                location, quantity, end_date, corrigendum_at, link, doc_url, est_value, emd,
                turnover_req_lakh, experience_req_years, mse_exemption, startup_exemption,
                mse_preference, documents, summary_hi, summary_en,
                extraction_status, extraction_meta, raw
         from public.tenders
         where external_id = $1
            or link like '%' || $1
            or doc_url like '%' || $1
         limit 1`,
    [idParam],
  );
  return res.rows[0] ?? null;
}

export async function resolveAuthoritativeBidIds(
  tender: TenderRecord | null,
  idParam: string,
  deps: PdfServiceDeps = {},
): Promise<{
  primaryBidId: string | null;
  parentBidId: string | null;
  parentBidNumber: string | null;
  title: string;
}> {
  const meta = (tender?.extraction_meta ?? {}) as Record<string, unknown>;
  const raw = (tender?.raw ?? {}) as Record<string, unknown>;

  let primaryBidId: string | null = null;
  const linkMatch = (tender?.link || tender?.doc_url || '').match(/showbidDocument\/(\d+)/);
  if (linkMatch) primaryBidId = linkMatch[1];
  else if (/^\d+$/.test(idParam)) primaryBidId = idParam;
  else if (typeof raw.b_id === 'string' || typeof raw.b_id === 'number') primaryBidId = String(raw.b_id);

  let parentBidId: string | null =
    (typeof meta.parent_bid_id === 'string' && meta.parent_bid_id) ||
    (typeof raw.b_id_parent === 'string' && raw.b_id_parent) ||
    (typeof raw.parent_bid_id === 'string' && raw.parent_bid_id) ||
    null;

  let parentBidNumber: string | null =
    (typeof meta.parent_bid_number === 'string' && meta.parent_bid_number) ||
    (typeof raw.b_bid_number_parent === 'string' && raw.b_bid_number_parent) ||
    (typeof raw.parent_bid_number === 'string' && raw.parent_bid_number) ||
    null;

  // For RA bids where parent_bid_id is missing or primaryBidId == parentBidId, verify directly against GeM
  const extId = tender?.external_id || (/^GEM\/\d{4}\//i.test(idParam) ? idParam : '');
  // ask GeM only once per tender (parent_checked is saved after the first reading)
  if (!isRemoteGemFetchDisabled() && extId && meta.parent_checked !== true && (!primaryBidId || (extId.includes('/R/') && !parentBidId))) {
    const lookup = deps.lookupGemParent ?? defaultLookupGemParent;
    const live = await lookup(extId).catch(() => ({ bidId: null, parentBidId: null, parentBidNumber: null }));
    if (live.bidId) primaryBidId = live.bidId;
    if (live.parentBidId) parentBidId = live.parentBidId;
    if (live.parentBidNumber) parentBidNumber = live.parentBidNumber;
  }

  return {
    primaryBidId,
    parentBidId,
    parentBidNumber,
    title: tender?.title || extId || idParam,
  };
}

export async function getOrParseTenderDetails(
  db: DbClient,
  idParam: string,
  options: { requireGemini?: boolean; force?: boolean; userId: string },
  deps: PdfServiceDeps = {},
) {
  const tender = await findTenderByIdOrExternal(db, idParam);
  const resolved = await resolveAuthoritativeBidIds(tender, idParam, deps);

  if (options.requireGemini && !env.OPENAI_API_KEY) {
    throw new PdfHttpError(503, 'OPENAI_API_KEY is not configured on the backend');
  }

  const meta = (tender?.extraction_meta ?? {}) as Record<string, unknown>;
  // A tender whose document was read by gem_bid_reader is never read (or downloaded) again, unless force=1.
  // Older readings (before gem_bid_reader) are read once more.
  const alreadyParsed = Boolean(tender && !options.force && meta.pdf_parsed === true && meta.pdf_reader === 'gem_bid_reader');

  const signed = createSignedPdfToken(idParam, options.userId);
  const signedPdfPath = `/api/tenders/${encodeURIComponent(idParam)}/pdf?uid=${encodeURIComponent(signed.uid)}&exp=${signed.exp}&sig=${signed.sig}`;

  const buildResponseFromDb = (t: TenderRecord, pdfPath: string | null, extraMeta: Record<string, unknown>) => ({
    tender_id: t.id,
    external_id: t.external_id,
    est_value: t.est_value,
    emd: t.emd,
    emd_required: (meta.emd_required as boolean | null | undefined) ?? null,
    turnover_req_lakh: t.turnover_req_lakh,
    experience_req_years: t.experience_req_years,
    mse_exemption: t.mse_exemption,
    startup_exemption: t.startup_exemption,
    mse_preference: t.mse_preference,
    past_performance_pct: (meta.past_performance_pct as number | null | undefined) ?? null,
    bid_offer_validity_days: (meta.bid_offer_validity_days as number | null | undefined) ?? null,
    ra_qualification_rule: (meta.ra_qualification_rule as string | null | undefined) ?? null,
    documents: cleanDocumentList(t.documents),
    summary_hi: t.summary_hi,
    summary_en: t.summary_en,
    parent_bid_id: resolved.parentBidId,
    parent_bid_number: resolved.parentBidNumber,
    from_parent_bid: Boolean(meta.from_parent_bid),
    source_pdf_url: (meta.source_pdf_url as string | undefined) || null,
    pdf_download_path: pdfPath,
    extraction_meta: {
      ...meta,
      gemini_configured: Boolean(env.OPENAI_API_KEY),
      ...extraMeta,
    },
  });

  if (alreadyParsed && tender) {
    return buildResponseFromDb(tender, signedPdfPath, { cached: true });
  }

  if (!options.force && isRemoteGemFetchDisabled()) {
    if (!tender) {
      throw new PdfHttpError(404, 'Tender not synced yet');
    }
    const store = getPdfStore();
    const hasCachedPdf = Boolean(
      (resolved.primaryBidId && (await store.get(pdfKey(resolved.primaryBidId)).catch(() => null))) ||
        (resolved.parentBidId && (await store.get(pdfKey(resolved.parentBidId)).catch(() => null))),
    );
    return buildResponseFromDb(tender, hasCachedPdf ? signedPdfPath : null, {
      cached: hasCachedPdf,
      remote_fetch_disabled: true,
      pending_sync: true,
    });
  }

  if (!resolved.primaryBidId && !resolved.parentBidId) {
    throw new PdfHttpError(404, 'No GeM bid document ID found for this tender');
  }

  const primaryId = resolved.primaryBidId || resolved.parentBidId!;
  const primaryUrl = `https://bidplus.gem.gov.in/showbidDocument/${primaryId}`;
  const fallbackUrl =
    resolved.parentBidId && resolved.parentBidId !== primaryId
      ? `https://bidplus.gem.gov.in/showbidDocument/${resolved.parentBidId}`
      : '';

  const cachedHash = options.force
    ? ''
    : (typeof meta.pdf_hash === 'string' ? meta.pdf_hash : '');

  const metaJson = JSON.stringify({
    external_id: tender?.external_id ?? idParam,
    parent_bid_id: resolved.parentBidId,
    parent_bid_number: resolved.parentBidNumber,
    ministry: tender?.ministry ?? null,
    department: tender?.department ?? null,
    organisation: tender?.organisation ?? null,
    location: tender?.location ?? null,
    quantity: tender?.quantity ?? null,
    end_date: tender?.end_date ?? null,
    corrigendum_at: tender?.corrigendum_at ?? null,
  });

  const runParser = deps.runParser ?? defaultRunPythonParser;
  let parsed: ParsedPdfDetails;
  try {
    parsed = await runParser({
      url: primaryUrl,
      fallbackUrl,
      title: resolved.title,
      cachedHash,
      metaJson,
    });
  } catch (err) {
    if (err instanceof PdfHttpError) {
      throw err;
    }
    const msg = (err as Error).message || 'PDF parsing failed';
    if (/0 bytes|Invalid PDF/i.test(msg)) {
      throw new PdfHttpError(422, msg);
    }
    throw new PdfHttpError(502, msg);
  }

  if (parsed.unchanged && tender) {
    return {
      tender_id: tender.id,
      external_id: tender.external_id,
      est_value: tender.est_value,
      emd: tender.emd,
      emd_required: (meta.emd_required as boolean | null | undefined) ?? null,
      turnover_req_lakh: tender.turnover_req_lakh,
      experience_req_years: tender.experience_req_years,
      mse_exemption: tender.mse_exemption,
      startup_exemption: tender.startup_exemption,
      mse_preference: tender.mse_preference,
      past_performance_pct: (meta.past_performance_pct as number | null | undefined) ?? null,
      bid_offer_validity_days: (meta.bid_offer_validity_days as number | null | undefined) ?? null,
      ra_qualification_rule: (meta.ra_qualification_rule as string | null | undefined) ?? null,
      documents: cleanDocumentList(tender.documents),
      summary_hi: tender.summary_hi,
      summary_en: tender.summary_en,
      parent_bid_id: resolved.parentBidId,
      parent_bid_number: resolved.parentBidNumber,
      from_parent_bid: Boolean(meta.from_parent_bid || parsed.from_parent_bid),
      source_pdf_url: parsed.source_pdf_url,
      pdf_download_path: signedPdfPath,
      extraction_meta: {
        ...meta,
        cached: true,
        unchanged_hash: true,
        gemini_configured: Boolean(env.OPENAI_API_KEY),
      },
    };
  }

  const fromParentResolved = Boolean(
    parsed.from_parent_bid ||
    (resolved.parentBidId && parsed.source_pdf_url?.endsWith(`/${resolved.parentBidId}`)),
  );

  const nextMeta = {
    ...meta,
    parent_bid_id: resolved.parentBidId,
    parent_bid_number: resolved.parentBidNumber,
    from_parent_bid: fromParentResolved,
    source_pdf_url: parsed.source_pdf_url,
    past_performance_pct: parsed.past_performance_pct,
    bid_offer_validity_days: parsed.bid_offer_validity_days,
    ra_qualification_rule: parsed.ra_qualification_rule,
    emd_required: parsed.emd_required,
    extraction_method: parsed.extraction_method,
    gemini_configured: parsed.gemini_configured,
    gemini_error: parsed.gemini_error,
    pdf_hash: parsed.content_hash ?? (typeof meta.pdf_hash === 'string' ? meta.pdf_hash : null),
    pdf_parsed: true,
    pdf_reader: 'gem_bid_reader',
    parent_checked: true,
  };

  if (tender) {
    await db.query(
      // normally keep values already stored; with force=1 the fresh reading wins
      `update public.tenders
       set est_value = case when $13 then coalesce($2, est_value) else coalesce(est_value, $2) end,
           emd = case when $13 then coalesce($3, emd) else coalesce(emd, $3) end,
           turnover_req_lakh = case when $13 then coalesce($4, turnover_req_lakh) else coalesce(turnover_req_lakh, $4) end,
           experience_req_years = case when $13 then coalesce($5, experience_req_years) else coalesce(experience_req_years, $5) end,
           mse_exemption = case when $13 then coalesce($6, mse_exemption) else coalesce(mse_exemption, $6) end,
           startup_exemption = case when $13 then coalesce($7, startup_exemption) else coalesce(startup_exemption, $7) end,
           mse_preference = case when $13 then coalesce($8, mse_preference) else coalesce(mse_preference, $8) end,
           documents = case when $9::text[] is not null and ($13 or coalesce(array_length(documents, 1), 0) = 0) then $9::text[] else documents end,
           summary_hi = case when $13 or summary_hi is null or length(summary_hi) < 250 then coalesce($10, summary_hi) else summary_hi end,
           summary_en = case when $13 or summary_en is null or length(summary_en) < 250 then coalesce($11, summary_en) else summary_en end,
           extraction_status = 'parsed',
           enriched_at = now(),
           extraction_meta = coalesce(extraction_meta, '{}'::jsonb) || $12::jsonb
       where id = $1`,
      [
        tender.id,
        parsed.est_value,
        parsed.emd,
        parsed.turnover_req_lakh,
        parsed.experience_req_years,
        parsed.mse_exemption,
        parsed.startup_exemption,
        parsed.mse_preference,
        parsed.documents?.length ? parsed.documents : null,
        parsed.summary_hi,
        parsed.summary_en,
        JSON.stringify(nextMeta),
        Boolean(options.force),
      ],
    );
  }

  const force = Boolean(options.force);
  const prefer = <T>(stored: T | null | undefined, fresh: T | null | undefined): T | null =>
    force ? (fresh ?? stored ?? null) : (stored !== null && stored !== undefined ? stored : (fresh ?? null));
  const keepSummary = (v: string | null | undefined) => !force && Boolean(v && v.length >= 250);

  return {
    tender_id: tender?.id ?? null,
    external_id: tender?.external_id ?? idParam,
    est_value: prefer(tender?.est_value, parsed.est_value),
    emd: prefer(tender?.emd, parsed.emd),
    emd_required: parsed.emd_required ?? null,
    turnover_req_lakh: prefer(tender?.turnover_req_lakh, parsed.turnover_req_lakh),
    experience_req_years: prefer(tender?.experience_req_years, parsed.experience_req_years),
    mse_exemption: prefer(tender?.mse_exemption, parsed.mse_exemption),
    startup_exemption: prefer(tender?.startup_exemption, parsed.startup_exemption),
    mse_preference: prefer(tender?.mse_preference, parsed.mse_preference),
    past_performance_pct: parsed.past_performance_pct ?? null,
    bid_offer_validity_days: parsed.bid_offer_validity_days ?? null,
    ra_qualification_rule: parsed.ra_qualification_rule ?? null,
    documents: (() => {
      const existing = cleanDocumentList(tender?.documents);
      const fresh = cleanDocumentList(parsed.documents);
      return !force && existing.length ? existing : fresh.length ? fresh : existing;
    })(),
    summary_hi: keepSummary(tender?.summary_hi) ? (tender?.summary_hi ?? null) : (parsed.summary_hi ?? tender?.summary_hi ?? null),
    summary_en: keepSummary(tender?.summary_en) ? (tender?.summary_en ?? null) : (parsed.summary_en ?? tender?.summary_en ?? null),
    parent_bid_id: resolved.parentBidId,
    parent_bid_number: resolved.parentBidNumber,
    from_parent_bid: fromParentResolved,
    source_pdf_url: parsed.source_pdf_url,
    pdf_download_path: signedPdfPath,
    extraction_meta: nextMeta,
  };
}
