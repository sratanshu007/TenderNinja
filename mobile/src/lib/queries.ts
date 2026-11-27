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
    const items = statuses
      ? TEST_MATCHES.filter((m) => statuses.includes(m.status))
      : TEST_MATCHES.filter((m) => m.status !== 'skipped');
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

export async function findLiveDevMatches(biz: Business, fallbackWebUrl: string): Promise<Match[]> {
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  const base = host ? `http://${host}:3000` : fallbackWebUrl.replace(/\/$/, '');
  const res = await fetch(`${base}/api/tenders/match`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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
