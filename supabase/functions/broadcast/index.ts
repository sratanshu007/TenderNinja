// Admin: customers ke group ko WhatsApp template broadcast
import { cors, db, getUser, json, pool } from '../_shared/core.ts';
import { logNotification, sendWaTemplate, waEnabled } from '../_shared/notify.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const u = await getUser(req);
  if (!u || u.profile?.role !== 'admin') return json({ error: 'sirf admin' }, 403);
  if (!waEnabled()) return json({ error: 'WhatsApp configured nahi' }, 400);
  const { segment = 'all', template, lang = 'hi', params = [], dry_run = false } = await req.json().catch(() => ({}));
  if (!template) return json({ error: 'template naam chahiye' }, 400);

  const { data: rows } = await db.from('admin_customer_overview').select('id,role,tier,sub_status,current_period_end');
  const now = Date.now();
  const owners = (rows ?? []).filter((r) => {
    if (r.role === 'admin') return false;
    const live = r.current_period_end && new Date(r.current_period_end).getTime() > now;
    if (segment === 'trial') return r.tier === 'trial' && live;
    if (segment === 'paid') return r.tier !== 'trial' && r.sub_status === 'active' && live;
    if (segment === 'expired') return !live;
    if (segment === 'consultant') return r.role === 'consultant';
    return true;
  }).map((r) => r.id);
  if (!owners.length) return json({ ok: true, sent: 0, targets: 0 });

  const { data: biz } = await db.from('businesses').select('id,name,whatsapp').in('owner_id', owners).not('whatsapp', 'is', null);
  const seen = new Set<string>();
  const targets = (biz ?? []).filter((b) => b.whatsapp && !seen.has(b.whatsapp) && seen.add(b.whatsapp)).slice(0, 1000);
  if (dry_run) return json({ ok: true, targets: targets.length });

  let sent = 0;
  await pool(targets, 5, async (b) => {
    const p = (params as string[]).map((x) => String(x).replaceAll('{name}', b.name));
    const r = await sendWaTemplate({ to: b.whatsapp!, template, lang, params: p });
    await logNotification({ business_id: b.id, type: 'broadcast', channel: 'whatsapp', ok: r.ok, error: r.error, payload: { template } });
    if (r.ok) sent++;
  });
  return json({ ok: true, sent, targets: targets.length });
});
