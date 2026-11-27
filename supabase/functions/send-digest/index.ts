// Cron: naye matches ka digest.
// Subah: WhatsApp + push (sab naye matches). Dopahar ({"push_only":true}): sirf app push, WhatsApp nahi (kharcha bachat).
// Consultant: har client ko (agar client_alerts on) report link WhatsApp pe + consultant ko ek combined digest.
import { db, env, fmtDate, isCron, json, pool, withRunLog } from '../_shared/core.ts';
import { logNotification, sendPush, sendWaTemplate, template, waEnabled } from '../_shared/notify.ts';

type M = { id: string; score: number; pushed_at: string | null; tenders: { title: string; department: string | null; organisation: string | null; end_date: string | null } };

Deno.serve(async (req) => {
  if (!isCron(req)) return json({ error: 'unauthorized' }, 401);
  const { push_only = false } = await req.json().catch(() => ({}));
  const job = push_only ? 'send-digest-push' : 'send-digest';

  const { stats } = await withRunLog(job, async (stats, errors) => {
    const { data: biz, error } = await db.rpc('active_businesses');
    if (error) throw new Error(error.message);
    const list = (biz ?? []) as { id: string; owner_id: string; user_id: string | null; name: string; whatsapp: string | null; whatsapp_alerts: boolean; client_alerts: boolean; report_token: string }[];
    const owners = [...new Set(list.map((b) => b.owner_id))];
    const { data: profs } = await db.from('profiles').select('id,language,role,phone,full_name,firm_name').in('id', owners.length ? owners : ['00000000-0000-0000-0000-000000000000']);
    type P = { id: string; language: string; role: string; phone: string | null; full_name: string | null; firm_name: string | null };
    const prof = new Map(((profs ?? []) as P[]).map((p) => [p.id, p]));
    const lang = new Map(((profs ?? []) as P[]).map((p) => [p.id, p.language]));
    const { data: wb } = await db.from('app_settings').select('value').eq('key', 'web_base_url').maybeSingle();
    const webBase = String(wb?.value ?? 'https://tenderninja.in').replace(/\/$/, '');
    const consultantTotals = new Map<string, { clients: number; total: number; top: string[] }>();
    let clientReports = 0;
    const appLink = env('APP_LINK', 'https://tenderninja.in/app');
    let wa = 0, push = 0, businesses = 0;
    const featCache = new Map<string, Record<string, unknown>>();
    const featuresOf = async (pid: string) => {
      if (!featCache.has(pid)) featCache.set(pid, ((await db.rpc('features_of', { p: pid })).data ?? {}) as Record<string, unknown>);
      return featCache.get(pid)!;
    };

    await pool(list, 5, async (b) => {
      let q = db.from('matches')
        .select('id,score,pushed_at,tenders(title,department,organisation,end_date)')
        .eq('business_id', b.id).is('notified_at', null).in('verdict', ['eligible', 'maybe'])
        .order('score', { ascending: false }).limit(50);
      if (push_only) q = q.is('pushed_at', null);
      const { data } = await q;
      const ms = (data ?? []) as unknown as M[];
      if (!ms.length) return; // naya tender nahi = koi message nahi
      businesses++;
      const l = lang.get(b.owner_id) ?? 'hi';
      const showScore = !!(await featuresOf(b.owner_id)).score;
      const line = (list: M[]) => list.slice(0, 3).map((m, i) => {
        const buyer = (m.tenders.department || m.tenders.organisation || '').slice(0, 40);
        return `${i + 1}) ${m.tenders.title.slice(0, 60)}${buyer ? ' (' + buyer + ')' : ''}, ${l === 'en' ? 'last date' : 'अंतिम तिथि'} ${fmtDate(m.tenders.end_date)}${showScore ? `, ${l === 'en' ? 'score' : 'स्कोर'} ${m.score}` : ''}`;
      }).join(' | ');
      const now = new Date().toISOString();

      const owner = prof.get(b.owner_id);
      const isConsultant = owner?.role === 'consultant';
      if (isConsultant && !push_only) {
        const c = consultantTotals.get(b.owner_id) ?? { clients: 0, total: 0, top: [] };
        c.clients++; c.total += ms.length; c.top.push(`${b.name.slice(0, 25)}: ${ms.length}`);
        consultantTotals.set(b.owner_id, c);
        // Client ko apna report link (consultant ke naam se)
        if (b.client_alerts && b.whatsapp && waEnabled()) {
          const tp = template('client_report', l);
          const firm = owner?.firm_name || owner?.full_name || 'TenderNinja';
          // Template: "Namaste {{1}}, {{2}} ki taraf se aaj aapke liye {{3}} naye tender mile. Pura report: {{4}}"
          const r = await sendWaTemplate({ to: b.whatsapp, template: tp.name, lang: tp.lang,
            params: [b.name, firm, String(ms.length), `${webBase}/r/${b.report_token}`] });
          await logNotification({ business_id: b.id, type: 'client_report', channel: 'whatsapp', ok: r.ok, error: r.error, payload: { count: ms.length } });
          if (r.ok) clientReports++; else errors.push(`WA client ${b.id}: ${r.error}`);
        }
      }

      // MSME: WhatsApp sirf subah wale run me, din me ek baar
      if (!isConsultant && !push_only && b.whatsapp_alerts && b.whatsapp && waEnabled()) {
        const tp = template('digest', l);
        const r = await sendWaTemplate({ to: b.whatsapp, template: tp.name, lang: tp.lang, params: [b.name, String(ms.length), line(ms), appLink] });
        await logNotification({ business_id: b.id, type: 'digest', channel: 'whatsapp', ok: r.ok, error: r.error, payload: { count: ms.length } });
        if (r.ok) wa++; else errors.push(`WA ${b.id}: ${r.error}`);
      }

      // Push: sirf wo jo pehle push nahi hue
      const fresh = ms.filter((m) => !m.pushed_at);
      if (fresh.length) {
        const title = l === 'en' ? `${fresh.length} new tenders for ${b.name}` : `${b.name} के लिए ${fresh.length} नए टेंडर`;
        push += await sendPush([b.owner_id, b.user_id ?? ''], title, line(fresh).slice(0, 180), { screen: 'feed', business_id: b.id });
        await db.from('matches').update({ pushed_at: now }).in('id', fresh.map((m) => m.id));
      }
      if (!push_only) await db.from('matches').update({ notified_at: now }).in('id', ms.map((m) => m.id));
    });
    // Consultant ko ek hi combined message (har client ka alag nahi)
    for (const [pid, c] of consultantTotals) {
      const p = prof.get(pid);
      if (!p?.phone || !waEnabled()) continue;
      const tp = template('consultant_digest', p.language);
      // Template: "{{1}}: aaj {{2}} clients ke liye {{3}} naye tender. {{4}} | App: {{5}}"
      const r = await sendWaTemplate({ to: p.phone.replace(/\D/g, ''), template: tp.name, lang: tp.lang,
        params: [p.firm_name || p.full_name || 'Namaste', String(c.clients), String(c.total), c.top.slice(0, 5).join(', '), appLink] });
      await logNotification({ profile_id: pid, type: 'consultant_digest', channel: 'whatsapp', ok: r.ok, error: r.error, payload: c });
      if (r.ok) wa++; else errors.push(`WA consultant ${pid}: ${r.error}`);
    }
    Object.assign(stats, { push_only, businesses, whatsapp: wa, client_reports: clientReports, push });
  });
  return json({ ok: true, stats });
});
