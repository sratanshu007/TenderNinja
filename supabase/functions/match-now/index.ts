// App: "Abhi tender dhoondho" — naya user ya profile badalne ke baad turant matching
import { cors, db, getUser, json } from '../_shared/core.ts';
import { type Business, matchBusiness } from '../_shared/matcher.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const u = await getUser(req);
  if (!u) return json({ error: 'login karein' }, 401);
  const { business_id } = await req.json().catch(() => ({}));
  if (!business_id) return json({ error: 'business_id chahiye' }, 400);

  const { data: biz } = await db.from('businesses').select('*').eq('id', business_id).maybeSingle();
  if (!biz || (biz.owner_id !== u.user.id && biz.user_id !== u.user.id)) return json({ error: 'access nahi' }, 403);
  const { data: access } = await db.rpc('has_active_access', { p: biz.owner_id });
  if (!access) return json({ error: 'PLAN_EXPIRED' }, 402);
  if (biz.last_matched_at && Date.now() - new Date(biz.last_matched_at).getTime() < 5 * 60e3) {
    return json({ ok: true, skipped: 'abhi-abhi match hua hai' });
  }
  try {
    const r = await matchBusiness(biz as Business, { sinceDays: 7 });
    return json({ ok: true, ...r });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
