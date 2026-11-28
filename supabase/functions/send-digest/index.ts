// Cron: naye matches ka daily FCM/Expo push digest (WhatsApp API hata diya hai)
import { db, fmtDate, isCron, json, pool, withRunLog } from '../_shared/core.ts';
import { sendPush } from '../_shared/notify.ts';

type M = { id: string; score: number; pushed_at: string | null; tenders: { title: string; department: string | null; organisation: string | null; end_date: string | null } };

Deno.serve(async (req) => {
  if (!isCron(req)) return json({ error: 'unauthorized' }, 401);
  const { push_only = false } = await req.json().catch(() => ({}));
  const job = push_only ? 'send-digest-push' : 'send-digest';

  const { stats } = await withRunLog(job, async (stats) => {
    const { data: biz, error } = await db.rpc('active_businesses');
    if (error) throw new Error(error.message);
    const list = (biz ?? []) as { id: string; owner_id: string; user_id: string | null; name: string; whatsapp_alerts: boolean }[];
    const owners = [...new Set(list.map((b) => b.owner_id))];
    const { data: profs } = await db.from('profiles').select('id,language,role,full_name,firm_name').in('id', owners.length ? owners : ['00000000-0000-0000-0000-000000000000']);
    type P = { id: string; language: string; role: string; full_name: string | null; firm_name: string | null };
    const lang = new Map(((profs ?? []) as P[]).map((p) => [p.id, p.language]));
    let push = 0, businesses = 0;

    await pool(list, 5, async (b) => {
      if (!b.whatsapp_alerts) return; // user ne alerts off rakhe hain
      let q = db.from('matches')
        .select('id,score,pushed_at,tenders(title,department,organisation,end_date)')
        .eq('business_id', b.id).is('notified_at', null).in('verdict', ['eligible', 'maybe'])
        .order('score', { ascending: false }).limit(50);
      if (push_only) q = q.is('pushed_at', null);
      const { data } = await q;
      const ms = (data ?? []) as unknown as M[];
      if (!ms.length) return;
      businesses++;
      const l = lang.get(b.owner_id) ?? 'hi';
      const summaryLine = ms.slice(0, 2).map((m, i) => {
        const buyer = (m.tenders.department || m.tenders.organisation || '').slice(0, 35);
        return `${i + 1}) ${m.tenders.title.slice(0, 55)}${buyer ? ' (' + buyer + ')' : ''} · ${fmtDate(m.tenders.end_date)}`;
      }).join(' | ');
      const now = new Date().toISOString();

      const fresh = ms.filter((m) => !m.pushed_at);
      if (fresh.length) {
        const title = l === 'en' ? `${fresh.length} new tenders for ${b.name}` : `${b.name} के लिए ${fresh.length} नए टेंडर`;
        push += await sendPush([b.owner_id, b.user_id ?? ''], title, summaryLine.slice(0, 180), { screen: 'feed', business_id: b.id }, 'digest', b.id);
        await db.from('matches').update({ pushed_at: now }).in('id', fresh.map((m) => m.id));
      }
      if (!push_only) await db.from('matches').update({ notified_at: now }).in('id', ms.map((m) => m.id));
    });
    Object.assign(stats, { push_only, businesses, push });
  });
  return json({ ok: true, stats });
});
