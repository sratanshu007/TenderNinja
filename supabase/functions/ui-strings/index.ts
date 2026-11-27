// App: regional bhasha (Bangla, Tamil...) ke baaki UI strings ek baar AI se translate, phir hamesha cache se.
import { cors, db, getUser, json } from '../_shared/core.ts';
import { aiJson } from '../_shared/ai.ts';

const NAMES: Record<string, string> = {
  bn: 'Bengali', mr: 'Marathi', gu: 'Gujarati', pa: 'Punjabi (Gurmukhi script)', ta: 'Tamil', te: 'Telugu',
  kn: 'Kannada', ml: 'Malayalam', or: 'Odia',
};

async function sha(s: string) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (!(await getUser(req))) return json({ error: 'login karein' }, 401);
  const { lang, strings } = await req.json().catch(() => ({}));
  if (!NAMES[lang] || !strings || typeof strings !== 'object') return json({ error: 'bad request' }, 400);
  const entries = Object.entries(strings as Record<string, string>)
    .filter(([k, v]) => /^[A-Za-z0-9_]{1,40}$/.test(k) && typeof v === 'string' && v.length <= 400).slice(0, 400);

  const keyed = await Promise.all(entries.map(async ([k, v]) => ({ k, v, h: 'ui:' + await sha(`${lang}|${v}`) })));
  const out: Record<string, string> = {};
  const { data: hits } = await db.from('text_cache').select('key,value').in('key', keyed.map((x) => x.h));
  const hitMap = new Map((hits ?? []).map((r) => [r.key as string, (r.value as { t: string }).t]));
  const missing = keyed.filter((x) => { const t = hitMap.get(x.h); if (t) out[x.k] = t; return !t; });

  for (let i = 0; i < missing.length; i += 80) {
    const chunk = missing.slice(i, i + 80);
    const src = Object.fromEntries(chunk.map((x) => [x.k, x.v]));
    const res = await aiJson<Record<string, string>>(
      `You translate mobile app UI strings for TenderNinja, a government-tender alert app for small Indian businesses, into simple everyday ${NAMES[lang]}. Keep placeholders like {n}, {d}, {name}, {url}, {a}, {b} exactly. Keep brand and technical words as they are: TenderNinja, GeM, WhatsApp, OTP, GST, GSTIN, PAN, Udyam, MSME, MSE, EMD, DSC, OEM, ISO, BIS, IFSC, CIN, DPIIT, ITR, CA, Pro, UP e-Tender, ₹ amounts. Keep emoji. Reply only with a JSON object using the same keys.`,
      src, 6000);
    const rows = [];
    for (const x of chunk) {
      const t = typeof res[x.k] === 'string' && res[x.k].trim() ? res[x.k].trim() : null;
      if (!t) continue;
      out[x.k] = t;
      rows.push({ key: x.h, lang, value: { t } });
    }
    if (rows.length) await db.from('text_cache').upsert(rows);
  }
  return json({ strings: out });
});
