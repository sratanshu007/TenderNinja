// Cron (roz 11:00 IST): trial/plan khatam hone par FCM/Expo Push reminder (Play policy: app me koi payment link nahi)
import { db, isCron, json, withRunLog } from '../_shared/core.ts';
import { sendPush } from '../_shared/notify.ts';

Deno.serve(async (req) => {
  if (!isCron(req)) return json({ error: 'unauthorized' }, 401);
  const { stats } = await withRunLog('billing-reminders', async (stats) => {
    const now = Date.now();
    const { data: subs } = await db.from('subscriptions').select('profile_id,tier,status,current_period_end')
      .in('status', ['trialing', 'active', 'cancelled', 'past_due'])
      .gte('current_period_end', new Date(now - 864e5).toISOString())
      .lte('current_period_end', new Date(now + 2 * 864e5).toISOString());
    const byProfile = new Map<string, { tier: string; end: string }>();
    for (const s of subs ?? []) byProfile.set(s.profile_id, { tier: s.tier, end: s.current_period_end });

    let sent = 0;
    for (const [pid, s] of byProfile) {
      const { data: fut } = await db.from('subscriptions').select('id').eq('profile_id', pid)
        .or(`status.eq.authenticated,and(status.eq.active,current_period_end.gt.${new Date(now + 3 * 864e5).toISOString()})`).limit(1);
      if (fut?.length) continue;
      const { data: active } = await db.from('subscriptions').select('id').eq('profile_id', pid).eq('status', 'active')
        .eq('cancel_at_period_end', false).not('razorpay_subscription_id', 'is', null).limit(1);
      if (active?.length) continue;
      const { data: done } = await db.from('notifications').select('id').eq('profile_id', pid).eq('type', 'billing')
        .gt('created_at', new Date(now - 20 * 3600e3).toISOString()).limit(1);
      if (done?.length) continue;

      const { data: p } = await db.from('profiles').select('id,full_name,language').eq('id', pid).maybeSingle();
      if (!p) continue;
      const days = Math.max(0, Math.ceil((new Date(s.end).getTime() - now) / 864e5));
      const isEn = p.language === 'en';
      const title = isEn ? 'Your TenderNinja plan is ending soon' : 'आपका TenderNinja प्लान जल्द खत्म हो रहा है';
      const body = isEn
        ? `${p.full_name || 'Hi'}, your ${s.tier} plan ends ${days === 0 ? 'today' : `in ${days} days`}.`
        : `${p.full_name || 'जी'}, आपका ${s.tier} प्लान ${days === 0 ? 'आज' : `${days} दिन में`} खत्म हो रहा है।`;
      const n = await sendPush([pid], title, body, { screen: 'plans' }, 'billing');
      if (n > 0) sent++;
    }
    Object.assign(stats, { candidates: byProfile.size, sent });
  });
  return json({ ok: true, stats });
});
