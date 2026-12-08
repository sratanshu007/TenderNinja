import type { DbClient } from '../../db/pool.js';
import { keywordMatchesText } from './keywordMatch.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const firstStr = (v: unknown) => {
  const x = Array.isArray(v) ? v[0] : v;
  return x == null ? null : String(x).trim() || null;
};

/**
 * GeM's *_sort dates look like "2026-12-04T11:00:00Z" but hold Indian time (the site shows 11:00 AM).
 * Reading the "Z" as UTC would put every deadline 5h30m late, so it is read as IST.
 */
export function gemDateToIso(v: string | null): string | null {
  if (!v) return null;
  const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)/);
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2].length === 5 ? m[2] + ':00' : m[2]}+05:30`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export async function fetchAndStoreGemTenders(db: DbClient, keywords: string[], maxKeywords = 10) {
  const kws = keywords.map((k) => k.trim()).filter(Boolean).slice(0, maxKeywords);
  if (!kws.length) return { fetched: 0, inserted: 0 };

  const initRes = await fetch('https://bidplus.gem.gov.in/all-bids', { headers: { 'User-Agent': UA } });
  const html = await initRes.text();
  const cookies = (initRes.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const csrf =
    (html.match(/name=["']csrf_bd_gem_nk["'][^>]*value=["']([^"']+)/i) ||
      html.match(/value=["']([^"']+)["'][^>]*name=["']csrf_bd_gem_nk/i) || [])[1] ||
    (cookies.match(/csrf_gem_cookie=([^;]+)/) || [])[1] ||
    '';
  if (!csrf) throw new Error(`GeM all-bids page gave no CSRF token (HTTP ${initRes.status}) - blocked or page changed`);

  let fetched = 0;
  let inserted = 0;

  for (const kw of kws) {
    const payload = {
      page: 1,
      param: { searchBid: kw, searchType: 'fullText' },
      filter: { bidStatusType: 'ongoing_bids', byType: 'all', highBidValue: '', byEndDate: { from: '', to: '' }, sort: 'Bid-Start-Date-Latest' },
    };
    const body = 'payload=' + encodeURIComponent(JSON.stringify(payload)) + '&csrf_bd_gem_nk=' + encodeURIComponent(csrf);
    const res = await fetch('https://bidplus.gem.gov.in/all-bids-data', {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: 'https://bidplus.gem.gov.in/all-bids',
        Cookie: cookies,
      },
      body,
    });
    if (!res.ok) continue;
    const data = (await res.json()) as { response?: { response?: { docs?: Record<string, unknown>[] } } };
    const docs = data?.response?.response?.docs ?? [];
    fetched += docs.length;

    for (const d of docs) {
      const bidId = firstStr(d.b_id);
      const bidNo = firstStr(d.b_bid_number);
      const parentBidId = firstStr(d.b_id_parent);
      const parentBidNo = firstStr(d.b_bid_number_parent);
      if (!bidNo) continue;
      const title = firstStr(d.b_category_name) || bidNo;
      const ministry = firstStr(d.ba_official_details_minName);
      const department = firstStr(d.ba_official_details_deptName);
      const organisation = firstStr(d.ba_official_details_orgName);
      // GeM full-text search also hits random words inside the bid; keep only tenders whose title really matches
      if (!keywordMatchesText(kw, title)) continue;
      const quantity = firstStr(d.b_total_quantity);
      const endDate = gemDateToIso(firstStr(d.final_end_date_sort));
      const startDate = gemDateToIso(firstStr(d.final_start_date_sort));
      const docBidId = parentBidId || bidId;
      const link = docBidId ? `https://bidplus.gem.gov.in/showbidDocument/${docBidId}` : 'https://bidplus.gem.gov.in/all-bids';
      const meta = parentBidId ? { parent_bid_id: parentBidId, parent_bid_number: parentBidNo } : null;

      const up = await db.query<{ id: string }>(
        `insert into public.tenders
           (source, external_id, title, ministry, department, organisation, quantity, end_date, link, doc_url, keywords_hit, extraction_meta, start_date)
         values ('GEM', $1, $2, $3, $4, $5, $6, $7, $8, $8, array[$9]::text[], $10, $11)
         on conflict (source, external_id) do update
           set end_date = coalesce(excluded.end_date, public.tenders.end_date),
               start_date = coalesce(public.tenders.start_date, excluded.start_date),
               extraction_meta = coalesce(public.tenders.extraction_meta, excluded.extraction_meta),
               keywords_hit = (
                 select array(select distinct unnest(public.tenders.keywords_hit || excluded.keywords_hit))
               )
         returning id`,
        [bidNo, title, ministry, department, organisation, quantity, endDate, link, kw, meta ? JSON.stringify(meta) : null, startDate],
      );
      if (up.rows[0]) inserted++;
    }
  }

  return { fetched, inserted };
}
