// Admin: customers ke group ko FCM / Expo Push broadcast (WhatsApp API ke bina)
import { cors, db, getUser, json } from '../_shared/core.ts';
import { sendPush } from '../_shared/notify.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const u = await getUser(req);
  if (!u || u.profile?.role !== 'admin') return json({ error: 'sirf admin' }, 403);
  const { segment = 'all', title, body, dry_run = false } = await req.json().catch(() => ({}));
  if (!title || !body) return json({ error: 'title aur body chahiye' }, 400);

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
  }).map((r) => r.id as string);

  if (!owners.length) return json({ ok: true, sent: 0, targets: 0 });
  const { data: tokens } = await db.from('push_tokens').select('profile_id').in('profile_id', owners);
  const targetIds = [...new Set((tokens ?? []).map((t) => t.profile_id as string))];
  if (dry_run) return json({ ok: true, targets: targetIds.length });

  const sent = await sendPush(targetIds, String(title), String(body), { screen: 'feed' }, 'broadcast');
  return json({ ok: true, sent, targets: targetIds.length });
});
