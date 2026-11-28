// TenderNinja — ek business ke liye tender matching (rules + feedback + AI)
import { db, env, pool } from './core.ts';
import { aiJson } from './ai.ts';

export interface Business {
  id: string;
  owner_id: string;
  name: string;
  keywords: string[];
  exclude_words: string[];
  sources: string[];
  max_value_lakh: number | null;
  turnover_lakh: number | null;
  experience_years: number | null;
  is_mse: boolean;
  is_startup: boolean;
  notes: string | null;
}

interface Tender {
  id: string;
  source: string;
  title: string;
  ministry: string | null;
  department: string | null;
  organisation: string | null;
  end_date: string | null;
  est_value: number | null;
  emd: number | null;
  turnover_req_lakh: number | null;
  experience_req_years: number | null;
  mse_exemption: boolean | null;
  startup_exemption: boolean | null;
  mse_preference: boolean | null;
  keywords_hit: string[];
  summary_en: string | null;
}

/** PostgREST or() filter ke liye keyword saaf karo */
export const safeKw = (k: string) =>
  String(k || '').toLowerCase().replace(/[^\p{L}\p{N}\s\-]/gu, ' ').replace(/\s+/g, ' ').trim();

const words = (s: string) => new Set(safeKw(s).split(' ').filter((w) => w.length > 2));
function similarity(a: string, b: string) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

const SYS = [
  'Tum Indian government tenders (GeM, UP e-Tender, CPPP) ke expert ho aur ek MSME ke liye tender chhaant rahe ho.',
  'Har tender ke liye batao: kya ye customer ke kaam/products/services se match karta hai aur kya wo isme bid kar sakta hai.',
  'Rules: kaam ya category match na ho to "not_eligible". Zaroori data missing ho to "maybe". Saaf match aur shartein poori hon to "eligible".',
  'score (0-100) = Match Score: kaam ka match, budget fit, turnover/experience fit, MSE preference. Ye jeetne ki guarantee nahi hai.',
  'reason_hi: Hindi (Devanagari) me 1 line, max 15 words. reason_en: English me 1 line, max 15 words.',
  'Sirf JSON do: {"results":[{"id":"1","verdict":"eligible|maybe|not_eligible","score":70,"reason_hi":"...","reason_en":"..."}]}',
].join('\n');

export async function matchBusiness(biz: Business, opts: { sinceDays?: number; maxAi?: number } = {}) {
  const sinceDays = opts.sinceDays ?? 3;
  const maxAi = opts.maxAi ?? Number(env('MAX_AI_PER_BUSINESS', '25'));
  const kws = (biz.keywords || []).map(safeKw).filter(Boolean).slice(0, 30);
  if (!kws.length) return { candidates: 0, inserted: 0, rejected: 0 };

  // 1) Keyword se candidate tenders (pichhle kuch din ke, jo abhi khule hain)
  const orParts: string[] = [];
  for (const k of kws) {
    orParts.push(`title.ilike.%${k}%`, `department.ilike.%${k}%`, `organisation.ilike.%${k}%`);
  }
  orParts.push(`keywords_hit.ov.{${kws.map((k) => `"${k}"`).join(',')}}`);
  const since = new Date(Date.now() - sinceDays * 864e5).toISOString();
  const { data: tenders, error } = await db
    .from('tenders')
    .select('id,source,title,ministry,department,organisation,end_date,est_value,emd,turnover_req_lakh,experience_req_years,mse_exemption,startup_exemption,mse_preference,keywords_hit,summary_en')
    .in('source', [...(biz.sources?.length ? biz.sources : ['GEM', 'UP']), 'MANUAL'])
    .gte('created_at', since)
    .or(orParts.join(','))
    .order('created_at', { ascending: false })
    .limit(300);
  if (error) throw new Error('tender query: ' + error.message);
  const openTill = Date.now() + 3600e3; // kam se kam 1 ghanta bacha ho
  let cands = ((tenders ?? []) as Tender[]).filter((t) => !t.end_date || new Date(t.end_date).getTime() > openTill);

  // 2) Jo pehle match ho chuke unhe hatao
  if (cands.length) {
    const { data: existing } = await db.from('matches').select('tender_id').eq('business_id', biz.id).in('tender_id', cands.map((t) => t.id));
    const done = new Set((existing ?? []).map((e) => e.tender_id));
    cands = cands.filter((t) => !done.has(t.id));
  }
  // 3) Exclude words
  const excl = (biz.exclude_words || []).map(safeKw).filter(Boolean);
  cands = cands.filter((t) => {
    const hay = safeKw([t.title, t.ministry, t.department, t.organisation].join(' '));
    return !excl.some((x) => hay.includes(x));
  });
  if (!cands.length) return { candidates: 0, inserted: 0, rejected: 0 };

  // 4) Feedback se seekhna (👎 jaise tender hatao, 👍 jaise ko boost)
  const { data: fb } = await db.from('matches').select('feedback, tenders(title)').eq('business_id', biz.id).neq('feedback', 0)
    .order('updated_at', { ascending: false }).limit(100);
  const downs = (fb ?? []).filter((f) => f.feedback === -1).map((f) => (f.tenders as unknown as { title: string })?.title || '');
  const ups = (fb ?? []).filter((f) => f.feedback === 1).map((f) => (f.tenders as unknown as { title: string })?.title || '');

  const rows: Record<string, unknown>[] = [];
  const forAi: { t: Tender; boost: number }[] = [];
  for (const t of cands) {
    const exempt = (biz.is_mse && t.mse_exemption) || (biz.is_startup && t.startup_exemption);
    let reason: [string, string] | null = null;
    if (t.est_value && biz.max_value_lakh && t.est_value > biz.max_value_lakh * 1e5) {
      reason = ['आपके बजट से बड़ा टेंडर', 'Above your budget limit'];
    } else if (!exempt && t.turnover_req_lakh != null && biz.turnover_lakh != null && t.turnover_req_lakh > biz.turnover_lakh) {
      reason = [`₹${t.turnover_req_lakh} लाख टर्नओवर चाहिए`, `Needs ₹${t.turnover_req_lakh} lakh turnover`];
    } else if (!exempt && t.experience_req_years != null && biz.experience_years != null && t.experience_req_years > biz.experience_years) {
      reason = [`${t.experience_req_years} साल का अनुभव चाहिए`, `Needs ${t.experience_req_years} years experience`];
    } else if (downs.some((d) => similarity(d, t.title) >= 0.6)) {
      reason = ['आपने ऐसे टेंडर पसंद नहीं किए', 'Similar to tenders you disliked'];
    }
    if (reason) {
      rows.push({ business_id: biz.id, tender_id: t.id, verdict: 'not_eligible', score: 0, reason_hi: reason[0], reason_en: reason[1], notified_at: new Date().toISOString() });
    } else {
      forAi.push({ t, boost: ups.some((u) => similarity(u, t.title) >= 0.5) ? 10 : 0 });
    }
  }
  const rejected = rows.length;

  // 5) AI check (max N; baaki agle run me)
  const batch = forAi.slice(0, maxAi);
  if (batch.length) {
    const profile = {
      kaam_keywords: kws.join(', '), notes: biz.notes, max_tender_value_lakh: biz.max_value_lakh,
      turnover_lakh: biz.turnover_lakh, experience_years: biz.experience_years, MSE: biz.is_mse, Startup: biz.is_startup,
    };
    const items = batch.map(({ t }, i) => ({
      id: String(i + 1), title: t.title, buyer: [t.ministry, t.department, t.organisation].filter(Boolean).join(' / '),
      source: t.source, est_value_rs: t.est_value, emd_rs: t.emd, turnover_req_lakh: t.turnover_req_lakh,
      experience_req_years: t.experience_req_years, mse_exemption: t.mse_exemption, mse_preference: t.mse_preference,
      summary: t.summary_en?.slice(0, 400) ?? null,
    }));
    let results: Record<string, { verdict?: string; score?: number; reason_hi?: string; reason_en?: string }> = {};
    try {
      const out = await aiJson<{ results: { id: string; verdict?: string; score?: number; reason_hi?: string; reason_en?: string }[] }>(
        SYS, { customer_profile: profile, tenders: items }, 3000, env('GEMINI_MATCH_MODEL', env('GEMINI_MODEL', 'gemini-2.5-flash')));
      for (const r of out.results ?? []) results[String(r.id)] = r;
    } catch (_e) {
      results = {};
    }
    batch.forEach(({ t, boost }, i) => {
      const a = results[String(i + 1)];
      const v = String(a?.verdict ?? 'maybe').toLowerCase();
      const verdict = v.startsWith('not') ? 'not_eligible' : v.startsWith('elig') ? 'eligible' : 'maybe';
      rows.push({
        business_id: biz.id, tender_id: t.id, verdict,
        score: Math.max(0, Math.min(100, Math.round((Number(a?.score) || 50) + boost))),
        reason_hi: a?.reason_hi ?? 'AI जांच नहीं हुई, खुद देख लें',
        reason_en: a?.reason_en ?? 'AI check failed, please review',
        notified_at: verdict === 'not_eligible' ? new Date().toISOString() : null,
      });
    });
  }

  if (rows.length) {
    const { error: e2 } = await db.from('matches').upsert(rows, { onConflict: 'business_id,tender_id', ignoreDuplicates: true });
    if (e2) throw new Error('matches insert: ' + e2.message);
  }
  await db.from('businesses').update({ last_matched_at: new Date().toISOString() }).eq('id', biz.id);
  return { candidates: cands.length, inserted: rows.length - rejected, rejected };
}

/** Kai businesses ek saath (concurrency ke saath) */
export async function matchMany(list: Business[], concurrency = 4) {
  return await pool(list, concurrency, async (b) => {
    try {
      return { id: b.id, ...(await matchBusiness(b)) };
    } catch (e) {
      return { id: b.id, error: String((e as Error).message) };
    }
  });
}
