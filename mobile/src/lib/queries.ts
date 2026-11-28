import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { supabase, type Business, type Features, type Match } from './supabase';

const TEST_MATCHES: Match[] = [
  {
    id: 'demo-1',
    business_id: 'dev-biz-1',
    verdict: 'eligible',
    score: 92,
    reason_hi: 'आपके कीवर्ड "Steel almirah" और टर्नओवर से पूरी तरह मैच करता है। MSE छूट लागू है।',
    reason_en: 'Matches your keyword "Steel almirah" and turnover. MSE exemption applies.',
    status: 'new',
    feedback: 0,
    created_at: new Date().toISOString(),
    tenders: {
      id: 't-1',
      source: 'GEM',
      external_id: 'GEM/2026/B/5812904',
      title: 'Supply of Steel Almirah & Book Racks for Government Inter College',
      ministry: 'Ministry of Education',
      department: 'Department of School Education',
      organisation: 'UP Secondary Education Department',
      location: 'Kanpur Nagar, Uttar Pradesh',
      quantity: '45 Nos',
      end_date: new Date(Date.now() + 5 * 86400000).toISOString(),
      prev_end_date: null,
      corrigendum_at: null,
      est_value: 850000,
      emd: 0,
      turnover_req_lakh: 10,
      experience_req_years: 1,
      mse_exemption: true,
      startup_exemption: true,
      mse_preference: true,
      link: 'https://bidplus.gem.gov.in/all-bids',
      summary_hi: 'कानपुर नगर के राजकीय इंटर कॉलेज के लिए 45 स्टील अलमारी और बुक रैक की सप्लाई। MSE और स्टार्टअप को EMD और टर्नओवर में पूरी छूट।',
      summary_en: 'Supply of 45 steel almirahs and book racks for GIC Kanpur. MSE and Startup exemption on EMD and turnover.',
      documents: ['GST Certificate', 'Udyam Registration'],
    },
  },
  {
    id: 'demo-2',
    business_id: 'dev-biz-1',
    verdict: 'eligible',
    score: 88,
    reason_hi: 'आपके कीवर्ड "Office chair" से मैच करता है। बजट ₹25 लाख के अंदर है।',
    reason_en: 'Matches your keyword "Office chair". Within your ₹25L budget limit.',
    status: 'interested',
    feedback: 1,
    note: 'GeM portal par specs check karne hain',
    created_at: new Date(Date.now() - 86400000).toISOString(),
    tenders: {
      id: 't-2',
      source: 'GEM',
      external_id: 'GEM/2026/B/5809412',
      title: 'Procurement of Revolving Office Chairs and Executive Tables',
      ministry: 'Ministry of Finance',
      department: 'Department of Revenue',
      organisation: 'Central GST Commissionerate Kanpur',
      location: 'Kanpur, Uttar Pradesh',
      quantity: '60 Nos',
      end_date: new Date(Date.now() + 7 * 86400000).toISOString(),
      prev_end_date: null,
      corrigendum_at: null,
      est_value: 620000,
      emd: 0,
      turnover_req_lakh: 8,
      experience_years: undefined,
      experience_req_years: 1,
      mse_exemption: true,
      startup_exemption: false,
      mse_preference: true,
      link: 'https://bidplus.gem.gov.in/all-bids',
      summary_hi: 'कानपुर CGST कार्यालय के लिए 60 ऑफिस चेयर और एग्जीक्यूटिव टेबल की सप्लाई। MSE छूट उपलब्ध।',
      summary_en: 'Supply of 60 revolving office chairs and executive tables for CGST Kanpur. MSE exemption available.',
      documents: ['GST Certificate', 'PAN Card', 'Udyam Registration'],
    } as Match['tenders'],
  },
  {
    id: 'demo-3',
    business_id: 'dev-biz-1',
    verdict: 'maybe',
    score: 76,
    reason_hi: 'आपके कीवर्ड "Library rack" से मैच करता है। अनुभव की शर्त जांचें।',
    reason_en: 'Matches your keyword "Library rack". Check experience requirement.',
    status: 'applied',
    feedback: 1,
    note: 'Bid submitted with Udyam exemption',
    created_at: new Date(Date.now() - 2 * 86400000).toISOString(),
    tenders: {
      id: 't-3',
      source: 'UP',
      external_id: 'UP/EDU/LKO/2026/114',
      title: 'Supply & Installation of Heavy Duty Library Steel Racks',
      ministry: 'Higher Education Department UP',
      department: 'Directorate of Higher Education',
      organisation: 'Lucknow University',
      location: 'Lucknow, Uttar Pradesh',
      quantity: '30 Units',
      end_date: new Date(Date.now() + 10 * 86400000).toISOString(),
      prev_end_date: null,
      corrigendum_at: null,
      est_value: 1150000,
      emd: 23000,
      turnover_req_lakh: 15,
      experience_req_years: 2,
      mse_exemption: true,
      startup_exemption: false,
      mse_preference: true,
      link: 'https://etender.up.nic.in/nicgep/app',
      summary_hi: 'लखनऊ विश्वविद्यालय के लिए 30 हैवी ड्यूटी लाइब्रेरी स्टील रैक की सप्लाई और इंस्टॉलेशन।',
      summary_en: 'Supply and installation of 30 heavy duty library steel racks for Lucknow University.',
      documents: ['GST Certificate', 'ITR 3 Years', 'Experience Certificate'],
    },
  },
  {
    id: 'demo-4',
    business_id: 'dev-biz-1',
    verdict: 'eligible',
    score: 95,
    reason_hi: 'आपके सभी कीवर्ड और टर्नओवर शर्तों से पूरा मेल।',
    reason_en: 'Full match with your keywords and turnover eligibility.',
    status: 'won',
    feedback: 1,
    created_at: new Date(Date.now() - 10 * 86400000).toISOString(),
    tenders: {
      id: 't-4',
      source: 'GEM',
      external_id: 'GEM/2026/B/5740110',
      title: 'Steel Storage Almirah for District Hospital Kanpur',
      ministry: 'Ministry of Health',
      department: 'State Health Society UP',
      organisation: 'CMO Kanpur Nagar',
      location: 'Kanpur Nagar, Uttar Pradesh',
      quantity: '25 Nos',
      end_date: new Date(Date.now() + 2 * 86400000).toISOString(),
      prev_end_date: null,
      corrigendum_at: null,
      est_value: 450000,
      emd: 0,
      turnover_req_lakh: 5,
      experience_req_years: 1,
      mse_exemption: true,
      startup_exemption: true,
      mse_preference: true,
      link: 'https://bidplus.gem.gov.in/all-bids',
      summary_hi: 'जिला अस्पताल कानपुर के लिए 25 स्टील स्टोरेज अलमारी की सप्लाई।',
      summary_en: 'Supply of 25 steel storage almirahs for District Hospital Kanpur.',
      documents: ['GST Certificate', 'Udyam Registration'],
    },
  },
];

/** Feed (plan restrictions server pe lagti hain: summary/score plan me na ho to null aata hai) */
export async function fetchFeed(businessId: string, statuses: string[] | null = null) {
  if (businessId === 'dev-biz-1') {
    const raw = await AsyncStorage.getItem(`ts.devMatches.${businessId}`);
    const liveSaved: Match[] = raw ? (JSON.parse(raw) as Match[]) : [];
    const baseList = liveSaved.length ? [...liveSaved, ...TEST_MATCHES] : TEST_MATCHES;
    const items = statuses
      ? baseList.filter((m) => statuses.includes(m.status))
      : baseList.filter((m) => m.status !== 'skipped');
    return { features: { active: true, tier: 'trial', summary: true, score: true, corrigendum: true } as Features, items };
  }
  if (businessId.startsWith('dev-biz-')) {
    const raw = await AsyncStorage.getItem(`ts.devMatches.${businessId}`);
    const saved: Match[] = raw ? (JSON.parse(raw) as Match[]) : [];
    const items = statuses ? saved.filter((m) => statuses.includes(m.status)) : saved.filter((m) => m.status !== 'skipped');
    return { features: { active: true, tier: 'trial', summary: true, score: true, corrigendum: true } as Features, items };
  }
  const { data, error } = await supabase.rpc('get_feed', { p_business: businessId, p_statuses: statuses, p_limit: 150 });
  if (error) throw error;
  const d = (data ?? {}) as { features?: Features; items?: Match[] };
  return { features: d.features ?? null, items: d.items ?? [] };
}

const GEM_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const firstStr = (v: unknown) => {
  const x = Array.isArray(v) ? v[0] : v;
  return x == null ? null : String(x).trim() || null;
};

/** Jab local :3000 web server band ho, tab phone se seedha GeM BidPlus se live tenders fetch karo */
async function fetchLiveGemDirect(biz: Business): Promise<Match[]> {
  const kws = (biz.keywords ?? []).map((k) => k.trim()).filter(Boolean).slice(0, 3);
  if (!kws.length) return [];

  const initRes = await fetch('https://bidplus.gem.gov.in/all-bids', {
    headers: { 'User-Agent': GEM_UA },
    credentials: 'include',
  });
  const html = await initRes.text();
  const rawCookie = initRes.headers.get('set-cookie') || '';
  const csrf =
    (html.match(/name=["']csrf_bd_gem_nk["'][^>]*value=["']([^"']+)/i) ||
      html.match(/value=["']([^"']+)["'][^>]*name=["']csrf_bd_gem_nk/i) || [])[1] ||
    (rawCookie.match(/csrf_gem_cookie=([^;]+)/) || [])[1] ||
    '';
  if (!csrf) return [];

  const exclude = (biz.exclude_words ?? []).map((w) => w.trim().toLowerCase()).filter(Boolean);
  const out: Match[] = [];
  const seen = new Set<string>();

  for (const kw of kws) {
    const payload = {
      page: 1,
      param: { searchBid: kw, searchType: 'fullText' },
      filter: { bidStatusType: 'ongoing_bids', byType: 'all', highBidValue: '', byEndDate: { from: '', to: '' }, sort: 'Bid-Start-Date-Latest' },
    };
    const body = 'payload=' + encodeURIComponent(JSON.stringify(payload)) + '&csrf_bd_gem_nk=' + encodeURIComponent(csrf);
    const res = await fetch('https://bidplus.gem.gov.in/all-bids-data', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'User-Agent': GEM_UA,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: 'https://bidplus.gem.gov.in/all-bids',
      },
      body,
    });
    if (!res.ok) continue;
    const json = await res.json();
    const docs: Record<string, unknown>[] = json?.response?.response?.docs ?? [];
    for (const d of docs) {
      const bidId = firstStr(d.b_id);
      const bidNo = firstStr(d.b_bid_number);
      if (!bidNo || seen.has(bidNo)) continue;
      const title = firstStr(d.b_category_name) || bidNo;
      const hay = `${title} ${firstStr(d.ba_official_details_deptName) ?? ''} ${firstStr(d.ba_official_details_orgName) ?? ''}`.toLowerCase();
      if (exclude.some((w) => hay.includes(w))) continue;

      seen.add(bidNo);
      const uncertain = biz.max_value_lakh != null;
      out.push({
        id: `live-${bidId || bidNo}`,
        business_id: biz.id,
        verdict: uncertain ? 'maybe' : 'eligible',
        score: uncertain ? 68 : 82,
        reason_hi: `आपके कीवर्ड "${kw}" से मैच करता है।`,
        reason_en: `Matches your keyword "${kw}".`,
        status: 'new',
        feedback: 0,
        created_at: new Date().toISOString(),
        tenders: {
          id: bidId || bidNo,
          source: 'GEM',
          external_id: bidNo,
          title,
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
          link: bidId ? `https://bidplus.gem.gov.in/showbidDocument/${bidId}` : 'https://bidplus.gem.gov.in/all-bids',
          summary_hi: null,
          summary_en: null,
          documents: [],
        },
      });
    }
  }
  return out.slice(0, 50);
}

export async function findLiveDevMatches(biz: Business, fallbackWebUrl: string): Promise<Match[]> {
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  const base = host ? `http://${host}:3000` : fallbackWebUrl.replace(/\/$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), host ? 4000 : 12000);
  try {
    const res = await fetch(`${base}/api/tenders/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        business_id: biz.id,
        keywords: biz.keywords,
        exclude_words: biz.exclude_words,
        sources: biz.sources,
        max_value_lakh: biz.max_value_lakh,
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { items?: Match[] };
    const items = data.items ?? [];
    await AsyncStorage.setItem(`ts.devMatches.${biz.id}`, JSON.stringify(items));
    return items;
  } catch {
    // Agar :3000 local server band ho to phone se seedha GeM BidPlus par search karo
    const direct = await fetchLiveGemDirect(biz);
    await AsyncStorage.setItem(`ts.devMatches.${biz.id}`, JSON.stringify(direct));
    return direct;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchMatch(id: string) {
  if (id.startsWith('demo-')) {
    const item = TEST_MATCHES.find((m) => m.id === id) ?? TEST_MATCHES[0];
    return { features: { active: true, tier: 'trial', summary: true, score: true, corrigendum: true } as Features, item };
  }
  if (id.startsWith('live-')) {
    const keys = await AsyncStorage.getAllKeys();
    for (const k of keys) {
      if (!k.startsWith('ts.devMatches.')) continue;
      const raw = await AsyncStorage.getItem(k);
      if (!raw) continue;
      const list = JSON.parse(raw) as Match[];
      const hit = list.find((m) => m.id === id);
      if (hit) return { features: { active: true, tier: 'trial', summary: true, score: true, corrigendum: true } as Features, item: hit };
    }
    return { features: null, item: null };
  }
  const { data, error } = await supabase.rpc('get_match', { p_id: id });
  if (error) throw error;
  const d = (data ?? {}) as { features?: Features; item?: Match };
  return { features: d.features ?? null, item: d.item ?? null };
}

/** "1.2.0" >= "1.10.0"? */
export function versionLess(a: string, b: string) {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) < (pb[i] ?? 0)) return true;
    if ((pa[i] ?? 0) > (pb[i] ?? 0)) return false;
  }
  return false;
}
