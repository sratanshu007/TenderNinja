// Cron (roz 11:00 IST): trial khatam hone wala / plan khatam → WhatsApp pe autopay link (app ke BAHAR, Play policy ke hisaab se)
import { db, env, isCron, json, withRunLog } from '../_shared/core.ts';
import { logNotification, sendWaTemplate, waEnabled } from '../_shared/notify.ts';
import { newPayLink } from '../_shared/razorpay.ts';

Deno.serve(async (req) => {
  if (!isCron(req)) return json({ error: 'unauthorized' }, 401);
  const { stats } = await withRunLog('billing-reminders', async (stats, errors) => {
    if (!waEnabled()) {
      stats.skipped = 'WhatsApp configured nahi';
      return;
    }
    const now = Date.now();
    // Jinka access 0–2 din me khatam hoga, ya kal khatam hua
    const { data: subs } = await db.from('subscriptions').select('profile_id,tier,status,current_period_end')
      .in('status', ['trialing', 'active', 'cancelled', 'past_due'])
      .gte('current_period_end', new Date(now - 864e5).toISOString())
      .lte('current_period_end', new Date(now + 2 * 864e5).toISOString());
    const byProfile = new Map<string, { tier: string; end: string }>();
    for (const s of subs ?? []) byProfile.set(s.profile_id, { tier: s.tier, end: s.current_period_end });

    let sent = 0;
    for (const [pid, s] of byProfile) {
      // Autopay pehle se laga hai (ya aage ka plan hai) to mat bhejo
      const { data: fut } = await db.from('subscriptions').select('id').eq('profile_id', pid)
        .or(`status.eq.authenticated,and(status.eq.active,current_period_end.gt.${new Date(now + 3 * 864e5).toISOString()})`).limit(1);
      if (fut?.length) continue;
      const { data: active } = await db.from('subscriptions').select('id').eq('profile_id', pid).eq('status', 'active')
        .eq('cancel_at_period_end', false).not('razorpay_subscription_id', 'is', null).limit(1);
      if (active?.length) continue; // autopay chalu, apne aap renew hoga
      // Aaj pehle bhej chuke?
      const { data: done } = await db.from('notifications').select('id').eq('profile_id', pid).eq('type', 'billing')
        .gt('created_at', new Date(now - 20 * 3600e3).toISOString()).limit(1);
      if (done?.length) continue;

      const { data: p } = await db.from('profiles').select('id,full_name,phone').eq('id', pid).maybeSingle();
      if (!p?.phone) continue;
      const days = Math.max(0, Math.ceil((new Date(s.end).getTime() - now) / 864e5));
      const link = await newPayLink(pid);
      const r = await sendWaTemplate({
        to: p.phone, template: env('WA_TPL_TRIAL', 'plan_ending'), lang: 'hi',
        params: [p.full_name || 'Ji', days === 0 ? 'आज' : `${days} दिन में`, link.url],
      });
      await logNotification({ profile_id: pid, type: 'billing', channel: 'whatsapp', ok: r.ok, error: r.error, payload: { days, tier: s.tier } });
      if (r.ok) sent++; else errors.push(`${pid}: ${r.error}`);
    }
    Object.assign(stats, { candidates: byProfile.size, sent });
  });
  return json({ ok: true, stats });
});
