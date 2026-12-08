import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';

/** GeM "2026-12-04T11:00:00Z" holds Indian time; read it as IST, not UTC. */
const gemIstIso = (v: string | null): string | null => {
  const m = v?.trim().match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?/);
  if (!m) return v ?? null;
  const d = new Date(`${m[1]}T${m[2]}:${m[3] ?? '00'}+05:30`);
  return Number.isNaN(d.getTime()) ? v : d.toISOString();
};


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
  parent_bid_id?: string | null;
  parent_bid_number?: string | null;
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
      const parentBidId = firstStr(d.b_id_parent);
      const parentBidNo = firstStr(d.b_bid_number_parent);
      if (!bidNo) continue;
      const url = bidId ? `https://bidplus.gem.gov.in/showbidDocument/${bidId}` : 'https://bidplus.gem.gov.in/all-bids';
      const title = firstStr(d.b_category_name) || bidNo;
      const minName = firstStr(d.ba_official_details_minName);
      const deptName = firstStr(d.ba_official_details_deptName);
      const orgName = firstStr(d.ba_official_details_orgName);
      const qty = firstStr(d.b_total_quantity);
      const endDate = firstStr(d.final_end_date_sort);
      const hiSummary = [
        '📋 GeM पोर्टल — आधिकारिक बिड सारांश',
        `• बिड संख्या (Bid No.): ${bidNo}`,
        parentBidNo ? `• मूल बिड (Parent Bid): ${parentBidNo} (शर्तें मूल बिड PDF से)` : null,
        `• वस्तु / कार्य श्रेणी: ${title}`,
        qty ? `• कुल मात्रा (Quantity): ${qty}` : null,
        minName ? `• मंत्रालय / राज्य: ${minName}` : null,
        deptName ? `• विभाग (Department): ${deptName}` : null,
        orgName ? `• संगठन (Organisation): ${orgName}` : null,
        endDate ? `• बिड समाप्ति तिथि: ${endDate.slice(0, 16).replace('T', ' ')}` : null,
        '• स्रोत: Government e-Marketplace (GeM) लाइव पोर्टल',
      ].filter(Boolean).join('\n');

      out.push({
        id: bidId || bidNo,
        source: 'GEM',
        external_id: bidNo,
        title,
        ministry: minName,
        department: deptName,
        organisation: orgName,
        location: null,
        quantity: qty,
        end_date: gemIstIso(endDate),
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
        summary_hi: hiSummary,
        summary_en: hiSummary,
        documents: [],
        keywords_hit: [kw],
        parent_bid_id: parentBidId,
        parent_bid_number: parentBidNo,
      });
    }
  }
  return out;
}

interface ProfileMatchInput {
  businessId: string;
  keywords: string[];
  excludeWords: string[];
  sources: string[];
  maxValueLakh: number | null;
  turnoverLakh: number | null;
  experienceYears: number | null;
  isMsme: boolean;
  isStartup: boolean;
  certifications: string[];
  hasPastOrders: boolean;
  productsText: string;
}

/** Keyword is relevant only if the whole phrase, or EVERY significant word of it, is in the text. */
function kwMatchesText(keyword: string, text: string): boolean {
  const kl = keyword.toLowerCase().trim();
  if (!kl) return false;
  const hay = text.toLowerCase();
  if (hay.includes(kl)) return true;
  const stop = new Set(['and', 'for', 'the', 'with', 'of', 'in', 'on', 'to', 'a', 'an', 'or']);
  const stem = (w: string) =>
    w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y'
    : w.length > 4 && w.endsWith('es') ? w.slice(0, -2)
    : w.length > 3 && w.endsWith('s') ? w.slice(0, -1)
    : w;
  const tokens = kl.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2 && !stop.has(w)).map(stem);
  return tokens.length > 0 && tokens.every((t) => hay.includes(t));
}

function matchTenders(tenders: RawTenderJson[], p: ProfileMatchInput) {
  const matches = [];
  const catTokens = p.productsText
    .toLowerCase()
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);

  for (const t of tenders) {
    if (!p.sources.includes(t.source)) continue;
    // keywords_hit only says which search term fetched the row, so it is NOT used for relevance
    const hay = [t.title, t.department, t.organisation].filter(Boolean).join(' ').toLowerCase();
    if (p.excludeWords.some((w) => hay.includes(w))) continue;

    const matched = p.keywords.length ? p.keywords.filter((k) => kwMatchesText(k, hay)) : t.keywords_hit ?? [];
    if (p.keywords.length && !matched.length) continue;
    if (p.maxValueLakh != null && t.est_value != null && t.est_value > p.maxValueLakh * 1e5) continue;

    const exempt = (p.isMsme && t.mse_exemption === true) || (p.isStartup && t.startup_exemption === true);
    if (t.turnover_req_lakh != null && p.turnoverLakh != null && t.turnover_req_lakh > p.turnoverLakh && !exempt) continue;
    if (t.experience_req_years != null && p.experienceYears != null && t.experience_req_years > p.experienceYears && !exempt) continue;

    let score = 50 + Math.min(25, matched.length * 10);
    const catHits = catTokens.filter((c) => hay.includes(c)).length;
    score += Math.min(8, catHits * 4);
    if (p.turnoverLakh != null && (t.turnover_req_lakh == null || p.turnoverLakh >= t.turnover_req_lakh)) score += 7;
    if (p.experienceYears != null && (t.experience_req_years == null || p.experienceYears >= t.experience_req_years)) score += 5;
    if (exempt || p.isMsme || p.isStartup) score += 3;
    if (p.certifications.length || p.hasPastOrders) score += 2;
    score = Math.min(98, score);

    const kwText = matched.slice(0, 3).join(', ') || 'tender';
    const uncertain =
      (p.maxValueLakh != null && t.est_value == null) ||
      (t.turnover_req_lakh != null && p.turnoverLakh == null && !exempt);
    matches.push({
      id: `live-${t.id}`,
      business_id: p.businessId,
      verdict: uncertain && score < 75 ? 'maybe' : 'eligible',
      score: uncertain ? Math.min(score, 74) : score,
      reason_hi: `आपकी प्रोफ़ाइल और कीवर्ड "${kwText}" से ${score}% मैच।`,
      reason_en: `${score}% profile & keyword match for "${kwText}".`,
      status: 'new',
      feedback: 0,
      created_at: new Date().toISOString(),
      tenders: t,
    });
  }
  return matches.sort((a, b) => b.score - a.score);
}

/** Local bridge: Business profile ke sabhi fields ke hisaab se latest_tenders.json + live GeM match karta hai */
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

    const profileInput: ProfileMatchInput = {
      businessId,
      keywords,
      excludeWords,
      sources,
      maxValueLakh,
      turnoverLakh: body.turnover_lakh != null ? Number(body.turnover_lakh) : null,
      experienceYears: body.experience_years != null ? Number(body.experience_years) : null,
      isMsme: Boolean(body.is_mse),
      isStartup: Boolean(body.is_startup),
      certifications: Array.isArray(body.certifications) ? body.certifications.map(String) : [],
      hasPastOrders: (Array.isArray(body.past_orders) && body.past_orders.length > 0) || (Boolean(body.notes) && !String(body.notes).includes('None')),
      productsText: String(body.products ?? ''),
    };

    const jsonPath = path.resolve(process.cwd(), '..', 'tender_scraper', 'latest_tenders.json');
    let tenders: RawTenderJson[] = [];
    try {
      tenders = JSON.parse(await readFile(jsonPath, 'utf-8')) as RawTenderJson[];
    } catch {
      tenders = [];
    }

    let matches = matchTenders(tenders, profileInput);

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
        matches = matchTenders(tenders, profileInput);
      }
    }

    return NextResponse.json({ items: matches.slice(0, 50) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message, items: [] }, { status: 500 });
  }
}
