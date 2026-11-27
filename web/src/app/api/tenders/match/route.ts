import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';

interface RawTenderJson {
  id: string;
  source: 'GEM' | 'UP' | 'CPPP' | 'MANUAL';
  external_id: string;
  title: string;
  ministry: string | null;
  department: string | null;
  organisation: string | null;
  location: string | null;
  quantity: string | null;
  end_date: string | null;
  prev_end_date: string | null;
  corrigendum_at: string | null;
  est_value: number | null;
  emd: number | null;
  turnover_req_lakh: number | null;
  experience_req_years: number | null;
  mse_exemption: boolean | null;
  startup_exemption: boolean | null;
  mse_preference: boolean | null;
  link: string | null;
  summary_hi: string | null;
  summary_en: string | null;
  documents: string[] | null;
  keywords_hit?: string[];
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const firstStr = (v: unknown) => {
  const x = Array.isArray(v) ? v[0] : v;
  return x == null ? null : String(x).trim() || null;
};

/** Seedha GeM BidPlus se live tenders fetch karta hai jab local cache me match na mile */
async function fetchLiveGem(keywords: string[]): Promise<RawTenderJson[]> {
  const initRes = await fetch('https://bidplus.gem.gov.in/all-bids', { headers: { 'User-Agent': UA } });
  const html = await initRes.text();
  const cookies = (initRes.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const csrf =
    (html.match(/name=["']csrf_bd_gem_nk["'][^>]*value=["']([^"\']+)/i) ||
      html.match(/value=["']([^"']+)["'][^>]*name=["']csrf_bd_gem_nk/i) || [])[1] ||
    (cookies.match(/csrf_gem_cookie=([^;]+)/) || [])[1] ||
    '';
  if (!csrf) return [];

  const out: RawTenderJson[] = [];
  for (const kw of keywords.slice(0, 3)) {
    const payload = {
      page: 1,
      param: { searchBid: kw, searchType: 'fullText' },
      filter: { bidStatusType: 'ongoing_bids', byType: 'all', highBidValue: '', byEndDate: { from: '', to: '' }, sort: 'Bid-Start-Date-Latest' },
    };
    const body = 'payload=' + encodeURIComponent(JSON.stringify(payload)) + '&csrf_bd_gem_nk=' + encodeURIComponent(csrf);
    const res = await fetch('https://bidplus.gem.gov.in/all-bids-data', {
      method: 'POST',
      body,
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: 'https://bidplus.gem.gov.in/all-bids',
        Cookie: cookies,
      },
    });
    if (!res.ok) continue;
    const data = await res.json();
    const docs: Record<string, unknown>[] = data?.response?.response?.docs ?? [];
    for (const d of docs) {
      const bidId = firstStr(d.b_id);
      const bidNo = firstStr(d.b_bid_number);
      if (!bidNo) continue;
      const url = bidId ? `https://bidplus.gem.gov.in/showbidDocument/${bidId}` : 'https://bidplus.gem.gov.in/all-bids';
      out.push({
        id: bidId || bidNo,
        source: 'GEM',
        external_id: bidNo,
        title: firstStr(d.b_category_name) || bidNo,
        ministry: firstStr(d.ba_official_details_minName),
        department: firstStr(d.ba_official_details_deptName),
        organisation: firstStr(d.ba_official_details_orgName),
        location: null,
        quantity: firstStr(d.b_total_quantity),
        end_date: firstStr(d.final_end_date_sort),
        prev_end_date: null,
        corrigendum_at: null,
        est_value: null,
        emd: null,
        turnover_req_lakh: null,
        experience_req_years: null,
        mse_exemption: null,
        startup_exemption: null,
        mse_preference: null,
        link: url,
        summary_hi: null,
        summary_en: null,
        documents: [],
        keywords_hit: [kw],
      });
    }
  }
  return out;
}

function matchTenders(
  tenders: RawTenderJson[],
  businessId: string,
  keywords: string[],
  excludeWords: string[],
  sources: string[],
  maxValueLakh: number | null
) {
  const matches = [];
  for (const t of tenders) {
    if (!sources.includes(t.source)) continue;
    const hay = [t.title, t.department, t.organisation, ...(t.keywords_hit ?? [])].filter(Boolean).join(' ').toLowerCase();
    if (excludeWords.some((w) => hay.includes(w))) continue;

    const matched = keywords.length ? keywords.filter((k) => hay.includes(k)) : t.keywords_hit ?? [];
    if (keywords.length && !matched.length) continue;
    if (maxValueLakh != null && t.est_value != null && t.est_value > maxValueLakh * 1e5) continue;

    const kwText = matched.slice(0, 3).join(', ') || 'tender';
    const uncertain = maxValueLakh != null && t.est_value == null;
    matches.push({
      id: `live-${t.id}`,
      business_id: businessId,
      verdict: uncertain ? 'maybe' : 'eligible',
      score: uncertain ? 68 : Math.min(95, 72 + matched.length * 8),
      reason_hi: `आपके कीवर्ड "${kwText}" से मैच करता है।`,
      reason_en: `Matches your keyword "${kwText}".`,
      status: 'new',
      feedback: 0,
      created_at: new Date().toISOString(),
      tenders: t,
    });
  }
  return matches;
}

/** Local bridge: Test Mode app ke liye latest_tenders.json + live GeM fallback se match karta hai */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const businessId = String(body.business_id ?? 'dev-biz');
    const keywords: string[] = Array.isArray(body.keywords)
      ? body.keywords.map((k: unknown) => String(k).trim().toLowerCase()).filter(Boolean)
      : [];
    const excludeWords: string[] = Array.isArray(body.exclude_words)
      ? body.exclude_words.map((k: unknown) => String(k).trim().toLowerCase()).filter(Boolean)
      : [];
    const sources: string[] = Array.isArray(body.sources) && body.sources.length ? body.sources : ['GEM', 'UP'];
    const maxValueLakh = body.max_value_lakh != null ? Number(body.max_value_lakh) : null;

    const jsonPath = path.resolve(process.cwd(), '..', 'tender_scraper', 'latest_tenders.json');
    let tenders: RawTenderJson[] = [];
    try {
      tenders = JSON.parse(await readFile(jsonPath, 'utf-8')) as RawTenderJson[];
    } catch {
      tenders = [];
    }

    let matches = matchTenders(tenders, businessId, keywords, excludeWords, sources, maxValueLakh);

    // Agar cache me match nahi mila aur GeM enabled hai, to seedha GeM portal se live fetch karo
    if (matches.length === 0 && sources.includes('GEM') && keywords.length > 0) {
      const fresh = await fetchLiveGem(keywords).catch(() => [] as RawTenderJson[]);
      if (fresh.length) {
        const byExt = new Map(tenders.map((t) => [t.external_id, t]));
        for (const f of fresh) {
          if (!byExt.has(f.external_id)) byExt.set(f.external_id, f);
        }
        tenders = [...byExt.values()];
        await writeFile(jsonPath, JSON.stringify(tenders.slice(0, 300), null, 2), 'utf-8').catch(() => null);
        matches = matchTenders(tenders, businessId, keywords, excludeWords, sources, maxValueLakh);
      }
    }

    return NextResponse.json({ items: matches.slice(0, 50) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message, items: [] }, { status: 500 });
  }
}
