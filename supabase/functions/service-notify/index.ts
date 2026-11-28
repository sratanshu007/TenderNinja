// App: koi bhi seva request aayi → admin users ko FCM/Expo push notification (WhatsApp API ke bina)
import { cors, db, getUser, json } from '../_shared/core.ts';
import { sendPush } from '../_shared/notify.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const u = await getUser(req);
  if (!u) return json({ error: 'login karein' }, 401);
  const { request_id } = await req.json().catch(() => ({}));
  const { data: r } = await db.from('service_requests')
    .select('id,requested_by,customer_note,services(name_en),businesses(name,city,district),tenders(title,external_id)')
    .eq('id', request_id).maybeSingle();
  if (!r || r.requested_by !== u.user.id) return json({ error: 'nahi mila' }, 404);

  const { data: admins } = await db.from('profiles').select('id').eq('role', 'admin');
  const adminIds = (admins ?? []).map((a) => a.id as string);
  if (adminIds.length) {
    const s = r.services as unknown as { name_en: string };
    const b = r.businesses as unknown as { name: string; city: string | null; district: string | null };
    await sendPush(adminIds, `New Service Request: ${s.name_en}`, `${b.name} (${b.city ?? b.district ?? '-'})`, { screen: 'services' });
  }
  return json({ ok: true });
});
