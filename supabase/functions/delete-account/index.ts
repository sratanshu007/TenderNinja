// App / website: user apna account aur saara data delete kare (Google Play ki zaroori shart)
import { cors, db, getUser, json } from '../_shared/core.ts';
import { cancelSubscription, liveAutopays } from '../_shared/razorpay.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const u = await getUser(req);
  if (!u) return json({ error: 'login karein' }, 401);
  if (u.profile?.role === 'admin') return json({ error: 'Admin account yahan se delete nahi hota' }, 400);
  // Pehle autopay band karo, taaki delete ke baad paisa na kate
  for (const s of await liveAutopays(u.user.id)) {
    try {
      if (s.status !== 'created') await cancelSubscription(s.razorpay_subscription_id!, false);
    } catch (_e) { /* Razorpay down ho to bhi delete karo; admin dekh lega */ }
  }
  // Document vault ki files (storage me) bhi hatao
  const { data: biz } = await db.from('businesses').select('id').eq('owner_id', u.user.id);
  for (const b of biz ?? []) {
    const { data: files } = await db.storage.from('documents').list(b.id, { limit: 1000 });
    if (files?.length) await db.storage.from('documents').remove(files.map((f) => `${b.id}/${f.name}`));
  }
  // profiles → businesses → matches, documents, service requests, push tokens, pay links: sab cascade se delete
  const { error } = await db.auth.admin.deleteUser(u.user.id);
  if (error) return json({ error: error.message }, 500);
  return json({ ok: true });
});
