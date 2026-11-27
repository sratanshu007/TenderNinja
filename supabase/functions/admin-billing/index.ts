// Admin panel: Razorpay plan banana, customer ko pay link bhejna, autopay band karna
import { cors, db, getUser, json } from '../_shared/core.ts';
import { env } from '../_shared/core.ts';
import { logNotification, sendWaTemplate, waEnabled } from '../_shared/notify.ts';
import { cancelSubscription, createRazorpayPlan, liveAutopays, newPayLink } from '../_shared/razorpay.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const u = await getUser(req);
  if (!u || u.profile?.role !== 'admin') return json({ error: 'sirf admin' }, 403);
  const body = await req.json().catch(() => ({}));

  try {
    switch (body.action) {
      case 'create_plan': {
        const { data: plan } = await db.from('plans').select('*').eq('code', body.code).maybeSingle();
        if (!plan) return json({ error: 'plan nahi mila' }, 404);
        const id = await createRazorpayPlan(plan);
        await db.from('plans').update({ razorpay_plan_id: id }).eq('code', plan.code);
        return json({ ok: true, razorpay_plan_id: id });
      }
      case 'send_link': {
        const { data: p } = await db.from('profiles').select('id,full_name,phone').eq('id', body.profile_id).maybeSingle();
        if (!p) return json({ error: 'customer nahi mila' }, 404);
        const link = await newPayLink(p.id);
        let sent = false;
        if (body.whatsapp !== false && waEnabled() && p.phone) {
          const r = await sendWaTemplate({ to: p.phone, template: env('WA_TPL_PAYLINK', 'billing_link'), lang: 'hi', params: [p.full_name || 'Ji', link.url] });
          await logNotification({ profile_id: p.id, type: 'billing', channel: 'whatsapp', ok: r.ok, error: r.error });
          sent = r.ok;
        }
        return json({ ok: true, url: link.url, whatsapp_sent: sent });
      }
      case 'cancel_autopay': {
        const live = await liveAutopays(body.profile_id);
        for (const s of live) {
          if (s.status === 'created') await db.from('subscriptions').update({ status: 'expired' }).eq('id', s.id);
          else await cancelSubscription(s.razorpay_subscription_id!, body.immediately ? false : true);
        }
        return json({ ok: true, cancelled: live.length });
      }
      default:
        return json({ error: 'unknown action' }, 400);
    }
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
