// App: koi bhi seva (Bid Seva, GeM registration, DSC...) ki request aayi → admin ko WhatsApp
import { cors, db, env, getUser, json } from '../_shared/core.ts';
import { sendWaTemplate, template, waClean, waEnabled } from '../_shared/notify.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const u = await getUser(req);
  if (!u) return json({ error: 'login karein' }, 401);
  const { request_id } = await req.json().catch(() => ({}));
  const { data: r } = await db.from('service_requests')
    .select('id,requested_by,customer_note,services(name_en,price_min,price_max),businesses(name,whatsapp,city,district),tenders(title,external_id)')
    .eq('id', request_id).maybeSingle();
  if (!r || r.requested_by !== u.user.id) return json({ error: 'nahi mila' }, 404);
  const admin = env('ADMIN_WHATSAPP');
  if (admin && waEnabled()) {
    const s = r.services as unknown as { name_en: string; price_min: number | null; price_max: number | null };
    const b = r.businesses as unknown as { name: string; whatsapp: string | null; city: string | null; district: string | null };
    const t = r.tenders as unknown as { title: string; external_id: string } | null;
    const detail = [t ? `${t.title.slice(0, 90)} (${t.external_id})` : '', r.customer_note ?? ''].filter(Boolean).join(' | ') || '-';
    const tp = template('service', 'hi');
    // Template: "Nayi seva request: {{1}} | Customer: {{2}} ({{3}}) | Phone: {{4}} | Detail: {{5}}"
    await sendWaTemplate({ to: admin, template: tp.name, lang: tp.lang,
      params: [s.name_en, b.name, b.city ?? b.district ?? '-', b.whatsapp ?? u.user.phone ?? '-', waClean(detail, 300)] });
  }
  return json({ ok: true });
});
