import type { DbClient } from '../../db/pool.js';
import { parentInfoFromRaw, type ScraperTenderRow } from './scraperBridge.js';

/**
 * Puts GeM listing rows (from the scraper database) into public.tenders.
 *
 * INSERT-ONLY: `on conflict (source, external_id) do nothing`. A tender that is already stored (with its parsed
 * conditions, summaries, matches...) is never touched.
 */
export interface ListingImportResult {
  received: number;
  usable: number;
  inserted: number;
  alreadyThere: number;
}

const COLUMNS = [
  'source', 'external_id', 'title', 'ministry', 'department', 'location', 'quantity', 'start_date', 'end_date',
  'est_value', 'emd', 'link', 'doc_url', 'summary_en', 'keywords_hit', 'raw', 'extraction_meta',
] as const;
const BATCH = 200;

function parseEmdNum(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const m = raw.replace(/[,₹\s]/g, '').match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

/** One row's values in COLUMNS order, or null when the row is not usable (no id/title, not GeM, already closed). */
function toValues(r: ScraperTenderRow): unknown[] | null {
  if (!r.tender_id || !r.title) return null;
  if ((r.portal ?? 'GEM').toUpperCase() !== 'GEM') return null;
  if (r.closing_date && new Date(r.closing_date).getTime() < Date.now()) return null;
  const raw = (r.raw_data ?? {}) as Record<string, unknown>;
  const { parentId, parentNo } = parentInfoFromRaw(raw);
  const meta = parentId ? { parent_bid_id: parentId, parent_bid_number: parentNo } : null;
  const docUrl = (Array.isArray(r.attachment_urls) && r.attachment_urls[0]) || r.detail_url || null;
  return [
    'GEM',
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
    [], // keywords_hit: a listing backfill is not tied to a keyword search
    JSON.stringify(raw),
    meta ? JSON.stringify(meta) : null,
  ];
}

export async function insertListingRows(db: DbClient, rows: ScraperTenderRow[]): Promise<ListingImportResult> {
  const seen = new Set<string>();
  const usable: unknown[][] = [];
  for (const r of rows) {
    const values = toValues(r);
    if (!values) continue;
    const id = String(values[1]);
    if (seen.has(id)) continue;
    seen.add(id);
    usable.push(values);
  }

  let inserted = 0;
  for (let i = 0; i < usable.length; i += BATCH) {
    const chunk = usable.slice(i, i + BATCH);
    const placeholders = chunk
      .map((_, row) => `(${COLUMNS.map((__, c) => `$${row * COLUMNS.length + c + 1}`).join(', ')})`)
      .join(', ');
    const params: unknown[] = [];
    for (const values of chunk) params.push(...values);
    const res = await db.query(
      `insert into public.tenders (${COLUMNS.join(', ')})
       values ${placeholders}
       on conflict (source, external_id) do nothing
       returning id`,
      params,
    );
    inserted += res.rowCount ?? res.rows.length;
  }
  return { received: rows.length, usable: usable.length, inserted, alreadyThere: usable.length - inserted };
}
