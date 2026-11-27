// App: tender ki summary / reason user ki bhasha (Bangla, Marathi, Tamil...) me.
// Hindi/English pehle se bane hote hain; baaki bhasha ke liye AI se ek baar translate karke cache.
import { cors, db, getUser, json } from '../_shared/core.ts';
import { aiJson } from '../_shared/ai.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const NAMES: Record<string, string> = {
  bn: 'Bengali', mr: 'Marathi', gu: 'Gujarati', pa: 'Punjabi (Gurmukhi)', ta: 'Tamil', te: 'Telugu',
  kn: 'Kannada', ml: 'Malayalam', or: 'Odia',
};

async function sha(s: string) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const u = await getUser(req);
  if (!u) return json({ error: 'login karein' }, 401);
  const { match_id, lang } = await req.json().catch(() => ({}));
  if (!NAMES[lang]) return json({ error: 'language' }, 400);

  // get_match user ke token se chalao taaki plan ki rok (summary sirf Pro) lagi rahe
  const userDb = createClient(
    Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization')! } }, auth: { persistSession: false } });
  const { data, error } = await userDb.rpc('get_match', { p_id: match_id });
  if (error || !data?.item) return json({ error: 'nahi mila' }, 404);
  const item = data.item as { reason_en: string | null; reason_hi: string | null; tenders: { summary_en: string | null; summary_hi: string | null } };
  const src = { reason: item.reason_en ?? item.reason_hi ?? '', summary: item.tenders.summary_en ?? item.tenders.summary_hi ?? '' };
  if (!src.reason && !src.summary) return json({ reason: null, summary: null });

  const key = await sha(`${lang}|${src.reason}|${src.summary}`);
  const { data: hit } = await db.from('text_cache').select('value').eq('key', key).maybeSingle();
  if (hit) return json(hit.value);

  const out = await aiJson<{ reason: string; summary: string }>(
    `Translate the JSON values into simple, everyday ${NAMES[lang]} for a small business owner. Keep numbers, ₹ amounts, dates, tender IDs, product names and English document names (GST, PAN, ITR, EMD, OEM) unchanged. Keep the "•" bullet separators. Reply only as JSON {"reason": "...", "summary": "..."}.`,
    src, 1500);
  const value = { reason: src.reason ? out.reason : null, summary: src.summary ? out.summary : null };
  await db.from('text_cache').upsert({ key, lang, value });
  return json(value);
});
