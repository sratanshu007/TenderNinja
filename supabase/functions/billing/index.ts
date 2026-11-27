// Public billing API (website ke /subscribe aur /pay/<token> pages ke liye). App isse call NAHI karta (Play policy).
// actions: request_link {phone} · info {token} · subscribe {token, plan_code} · cancel {token}
import { cors, db, json } from '../_shared/core.ts';
import { logNotification, sendWaTemplate, waEnabled } from '../_shared/notify.ts';
import { cancelSubscription, createSubscription, gstPercent, liveAutopays, newPayLink } from '../_shared/razorpay.ts';
import { env } from '../_shared/core.ts';

async function profileFromToken(token: string) {
  if (!/^[0-9a-f-]{36}$/i.test(token || '')) return null;
  const { data } = await db.from('pay_links').select('profile_id,expires_at').eq('token', token).maybeSingle();
  if (!data || new Date(data.expires_at).getTime() < Date.now()) return null;
  await db.from('pay_links').update({ last_used_at: new Date().toISOString() }).eq('token', token);
  const { data: p } = await db.from('profiles').select('id,full_name,phone,role').eq('id', data.profile_id).maybeSingle();
  return p;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const body = await req.json().catch(() => ({}));
  const action = String(body.action ?? '');

  try {
    // ---- Website: "mobile number daalo, WhatsApp pe link aayega" ----
    if (action === 'request_link') {
      const digits = String(body.phone ?? '').replace(/\D/g, '');
      const phone = digits.length === 10 ? '91' + digits : digits;
      // Hamesha same jawab (kaunsa number registered hai, ye bahar na pata chale)
      const okReply = json({ ok: true, message: 'Agar ye number TenderNinja pe registered hai, to WhatsApp pe link aa jaayega.' });
      if (phone.length < 12) return okReply;
      const { data: p } = await db.from('profiles').select('id,full_name').eq('phone', phone).maybeSingle();
      if (!p) return okReply;
      const { data: recent } = await db.from('pay_links').select('token').eq('profile_id', p.id)
        .gt('created_at', new Date(Date.now() - 2 * 60e3).toISOString()).limit(1);
      if (recent?.length) return okReply; // 2 min me ek hi link
      const link = await newPayLink(p.id);
      if (waEnabled()) {
        const r = await sendWaTemplate({ to: phone, template: env('WA_TPL_PAYLINK', 'billing_link'), lang: 'hi', params: [p.full_name || 'Ji', link.url] });
        await logNotification({ profile_id: p.id, type: 'billing', channel: 'whatsapp', ok: r.ok, error: r.error });
      }
      return okReply;
    }

    const p = await profileFromToken(String(body.token ?? ''));
    if (!p) return json({ error: 'Link expire ho gaya ya galat hai. Website se naya link maangein.' }, 404);

    if (action === 'info') {
      const [{ data: f }, { data: plans }, autopays, gst] = await Promise.all([
        db.rpc('features_of', { p: p.id }),
        db.from('plans').select('code,tier,name_hi,name_en,price_inr,billing,client_limit,keyword_limit,feat_summary,feat_score,feat_corrigendum,features_hi,features_en,sort,razorpay_plan_id')
          .eq('active', true).order('sort'),
        liveAutopays(p.id),
        gstPercent(),
      ]);
      const isConsultant = p.role === 'consultant';
      return json({
        ok: true,
        profile: { name: p.full_name, phone: p.phone, role: p.role },
        features: f,
        autopays,
        gst_percent: gst,
        plans: (plans ?? []).filter((x) => (isConsultant ? x.tier.startsWith('consultant') : !x.tier.startsWith('consultant')))
          .map((x) => ({ ...x, available: !!x.razorpay_plan_id, razorpay_plan_id: undefined })),
      });
    }

    if (action === 'subscribe') {
      const { data: plan } = await db.from('plans').select('*').eq('code', body.plan_code).eq('active', true).maybeSingle();
      if (!plan) return json({ error: 'Plan nahi mila' }, 400);
      if (!plan.razorpay_plan_id) return json({ error: 'Ye plan abhi uplabdh nahi hai' }, 400);
      if (plan.tier.startsWith('consultant') !== (p.role === 'consultant')) return json({ error: 'Ye plan aapke account type ke liye nahi hai' }, 400);
      // Same plan ka autopay pehle se laga hai?
      const live = await liveAutopays(p.id);
      const same = live.find((s) => s.plan_code === plan.code && ['authenticated', 'active'].includes(s.status) && !s.cancel_at_period_end);
      if (same) return json({ error: 'Is plan ka autopay pehle se chalu hai' }, 400);
      const sub = await createSubscription(p.id, plan);
      return json({ ok: true, ...sub });
    }

    if (action === 'cancel') {
      const live = await liveAutopays(p.id);
      for (const s of live) {
        if (s.status === 'created') {
          await db.from('subscriptions').update({ status: 'expired' }).eq('id', s.id);
          continue;
        }
        await cancelSubscription(s.razorpay_subscription_id!, true);
      }
      return json({ ok: true, cancelled: live.length });
    }

    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
