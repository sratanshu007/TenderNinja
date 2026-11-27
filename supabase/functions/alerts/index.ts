// Cron: (1) closing se 2 din pehle reminder (2) corrigendum / date badli alert (3) document expiry (15 din pehle)
import { db, fmtDate, isCron, json, withRunLog } from '../_shared/core.ts';
import { logNotification, sendPush, sendWaTemplate, template, waEnabled } from '../_shared/notify.ts';

type Row = {
  id: string; status: string; created_at: string; notified_at: string | null; corrigendum_notified_at: string | null;
  businesses: { id: string; name: string; whatsapp: string | null; whatsapp_alerts: boolean; owner_id: string; user_id: string | null };
  tenders: { title: string; external_id: string; end_date: string | null; prev_end_date: string | null; corrigendum_at: string | null };
};

Deno.serve(async (req) => {
  if (!isCron(req)) return json({ error: 'unauthorized' }, 401);
  const { stats } = await withRunLog('alerts', async (stats, errors) => {
    const now = new Date();
    const in2d = new Date(now.getTime() + 2 * 864e5);
    const langCache = new Map<string, string>();
    const langOf = async (pid: string) => {
      if (!langCache.has(pid)) {
        const { data } = await db.from('profiles').select('language').eq('id', pid).maybeSingle();
        langCache.set(pid, data?.language ?? 'hi');
      }
      return langCache.get(pid)!;
    };
    const featCache = new Map<string, Record<string, unknown>>();
    const featuresOf = async (pid: string) => {
      if (!featCache.has(pid)) featCache.set(pid, ((await db.rpc('features_of', { p: pid })).data ?? {}) as Record<string, unknown>);
      return featCache.get(pid)!;
    };
    const sel = 'id,status,created_at,notified_at,corrigendum_notified_at,businesses!inner(id,name,whatsapp,whatsapp_alerts,owner_id,user_id),tenders!inner(title,external_id,end_date,prev_end_date,corrigendum_at)';

    // ---- 1. Deadline reminders ----
    const { data: due, error: e1 } = await db.from('matches').select(sel)
      .in('status', ['interested', 'applied']).is('reminded_at', null)
      .gt('tenders.end_date', now.toISOString()).lte('tenders.end_date', in2d.toISOString()).limit(500);
    if (e1) errors.push('reminder query: ' + e1.message);
    let reminders = 0;
    for (const m of (due ?? []) as unknown as Row[]) {
      const b = m.businesses, t = m.tenders;
      if (!(await featuresOf(b.owner_id)).active) continue;
      const l = await langOf(b.owner_id);
      if (b.whatsapp && b.whatsapp_alerts && waEnabled()) {
        const tp = template('reminder', l);
        const r = await sendWaTemplate({ to: b.whatsapp, template: tp.name, lang: tp.lang, params: [b.name, t.title.slice(0, 120), t.external_id, fmtDate(t.end_date)] });
        await logNotification({ business_id: b.id, type: 'reminder', channel: 'whatsapp', ok: r.ok, error: r.error });
        if (!r.ok) errors.push(`WA reminder ${m.id}: ${r.error}`);
      }
      await sendPush([b.owner_id, b.user_id ?? ''],
        l === 'en' ? 'Tender closing soon' : 'टेंडर की आखिरी तारीख करीब है',
        `${t.title.slice(0, 80)} — ${fmtDate(t.end_date)}`, { screen: 'tender', match_id: m.id });
      await db.from('matches').update({ reminded_at: now.toISOString() }).eq('id', m.id);
      reminders++;
    }

    // ---- 2. Corrigendum / date change ----
    const { data: corr, error: e2 } = await db.from('matches').select(sel)
      .in('status', ['new', 'interested', 'applied']).not('notified_at', 'is', null)
      .gte('tenders.corrigendum_at', new Date(now.getTime() - 3 * 864e5).toISOString()).limit(500);
    if (e2) errors.push('corrigendum query: ' + e2.message);
    let corrigenda = 0;
    for (const m of (corr ?? []) as unknown as Row[]) {
      const b = m.businesses, t = m.tenders;
      const last = new Date(m.corrigendum_notified_at ?? m.notified_at ?? m.created_at).getTime();
      if (!t.corrigendum_at || new Date(t.corrigendum_at).getTime() <= last) continue;
      const f = await featuresOf(b.owner_id);
      if (!f.active || !f.corrigendum) continue; // Basic plan me corrigendum alert nahi
      const l = await langOf(b.owner_id);
      if (b.whatsapp && b.whatsapp_alerts && waEnabled()) {
        const tp = template('corrigendum', l);
        const r = await sendWaTemplate({ to: b.whatsapp, template: tp.name, lang: tp.lang,
          params: [b.name, t.title.slice(0, 120), fmtDate(t.prev_end_date), fmtDate(t.end_date)] });
        await logNotification({ business_id: b.id, type: 'corrigendum', channel: 'whatsapp', ok: r.ok, error: r.error });
        if (!r.ok) errors.push(`WA corrigendum ${m.id}: ${r.error}`);
      }
      await sendPush([b.owner_id, b.user_id ?? ''],
        l === 'en' ? 'Tender date changed' : 'टेंडर की तारीख बदली',
        `${t.title.slice(0, 80)}: ${fmtDate(t.prev_end_date)} → ${fmtDate(t.end_date)}`, { screen: 'tender', match_id: m.id });
      await db.from('matches').update({ corrigendum_notified_at: now.toISOString() }).eq('id', m.id);
      corrigenda++;
    }
    // ---- 3. Document expiry: GST/ISO/DSC wagairah 15 din me khatam ----
    const in15 = new Date(now.getTime() + 15 * 864e5).toISOString().slice(0, 10);
    const { data: docs, error: e3 } = await db.from('business_documents')
      .select('id,doc_type,valid_till,businesses!inner(id,name,whatsapp,whatsapp_alerts,owner_id,user_id)')
      .lte('valid_till', in15).gte('valid_till', now.toISOString().slice(0, 10)).is('reminded_at', null).limit(500);
    if (e3) errors.push('doc expiry query: ' + e3.message);
    let docAlerts = 0;
    type D = { id: string; doc_type: string; valid_till: string; businesses: Row['businesses'] };
    for (const d of (docs ?? []) as unknown as D[]) {
      const b = d.businesses;
      if (!(await featuresOf(b.owner_id)).active) continue;
      const l = await langOf(b.owner_id);
      const docName = d.doc_type.toUpperCase().replace(/_/g, ' ');
      if (b.whatsapp && b.whatsapp_alerts && waEnabled()) {
        const tp = template('doc_expiry', l);
        // Template: "{{1}}: aapka {{2}} {{3}} ko khatam ho raha hai. Renew karein taaki tender me dikkat na ho."
        const r = await sendWaTemplate({ to: b.whatsapp, template: tp.name, lang: tp.lang, params: [b.name, docName, fmtDate(d.valid_till)] });
        await logNotification({ business_id: b.id, type: 'doc_expiry', channel: 'whatsapp', ok: r.ok, error: r.error });
        if (!r.ok) errors.push(`WA doc ${d.id}: ${r.error}`);
      }
      await sendPush([b.owner_id, b.user_id ?? ''], l === 'en' ? 'Document expiring soon' : 'डॉक्युमेंट की वैलिडिटी खत्म होने वाली है',
        `${b.name}: ${docName} — ${fmtDate(d.valid_till)}`, { screen: 'documents', business_id: b.id });
      await db.from('business_documents').update({ reminded_at: now.toISOString() }).eq('id', d.id);
      docAlerts++;
    }
    Object.assign(stats, { reminders, corrigenda, doc_alerts: docAlerts });
  });
  return json({ ok: true, stats });
});
