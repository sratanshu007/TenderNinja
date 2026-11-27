// Razorpay webhook: autopay laga / charge hua / fail / cancel. Har event ek hi baar process (idempotent).
import { db, env, json } from '../_shared/core.ts';
import { cancelSubscription } from '../_shared/razorpay.ts';
import { verifySignature } from '../_shared/rzsig.ts';

Deno.serve(async (req) => {
  const raw = await req.text();
  if (!(await verifySignature(raw, req.headers.get('x-razorpay-signature') ?? '', env('RAZORPAY_WEBHOOK_SECRET')))) {
    return json({ error: 'bad signature' }, 401);
  }
  const evt = JSON.parse(raw);
  const s = evt?.payload?.subscription?.entity;
  const pay = evt?.payload?.payment?.entity;
  const eventId = req.headers.get('x-razorpay-event-id') ?? `${evt.event}:${s?.id ?? ''}:${pay?.id ?? ''}:${evt.created_at ?? ''}`;

  // Idempotency: same event dobara aaye to chhod do
  const { error: dup } = await db.from('billing_events').insert({ id: eventId, event: evt.event, razorpay_subscription_id: s?.id ?? null, payload: evt });
  if (dup) return json({ ok: true, duplicate: true });
  if (!s?.id) return json({ ok: true, ignored: evt?.event });

  const periodEnd = s.current_end ? new Date(s.current_end * 1000).toISOString() : null;
  const { data: rows } = await db.from('subscriptions').select('id,profile_id,plan_code').eq('razorpay_subscription_id', s.id);
  let row = rows?.[0];

  // Row nahi mili (jaise Razorpay dashboard se bana) → notes se banao
  if (!row && s.notes?.profile_id) {
    const { data: plan } = await db.from('plans').select('*').eq('code', s.notes.plan_code).maybeSingle();
    const { data: ins } = await db.from('subscriptions').insert({
      profile_id: s.notes.profile_id, plan_code: plan?.code ?? null, tier: plan?.tier ?? 'basic', status: 'created',
      current_period_end: new Date().toISOString(), client_limit: plan?.client_limit ?? 1, razorpay_subscription_id: s.id,
    }).select('id,profile_id,plan_code').single();
    row = ins ?? undefined;
  }
  if (!row) return json({ ok: true, unknown_subscription: s.id });

  const patch: Record<string, unknown> = {};
  switch (evt.event) {
    case 'subscription.authenticated': { // autopay approve hua, pehla charge baad me (trial ke baad)
      patch.status = 'authenticated';
      // Pehle charge tak + 1 din grace: trial khatam hote hi charge me der ho to bhi access na ruke
      const start = s.start_at ? s.start_at * 1000 : Date.now();
      patch.current_period_end = new Date(start + 864e5).toISOString();
      break;
    }
    case 'subscription.activated':
    case 'subscription.charged':
    case 'subscription.resumed':
      patch.status = 'active';
      if (periodEnd) patch.current_period_end = periodEnd;
      break;
    case 'subscription.pending': // payment fail, Razorpay retry karega — period end tak access
    case 'subscription.halted':
      patch.status = 'past_due';
      break;
    case 'subscription.cancelled':
    case 'subscription.completed':
      patch.status = 'cancelled'; // current_period_end tak access rahega
      patch.cancel_at_period_end = true;
      break;
    default:
      return json({ ok: true, ignored: evt.event });
  }
  await db.from('subscriptions').update(patch).eq('id', row.id);

  // Payment record
  if (pay?.id && evt.event === 'subscription.charged') {
    await db.from('payments').upsert({
      id: pay.id, profile_id: row.profile_id, razorpay_subscription_id: s.id, plan_code: row.plan_code,
      amount_inr: (pay.amount ?? 0) / 100, status: pay.status ?? 'captured', invoice_id: pay.invoice_id ?? null, method: pay.method ?? null,
    });
  }

  // Upgrade / plan change: naya autopay chalu hua to purane autopay band (double charge na ho)
  if (patch.status === 'active' || patch.status === 'authenticated') {
    const { data: others } = await db.from('subscriptions').select('razorpay_subscription_id,status')
      .eq('profile_id', row.profile_id).neq('id', row.id).not('razorpay_subscription_id', 'is', null)
      .in('status', ['authenticated', 'active', 'past_due', 'created']);
    for (const o of others ?? []) {
      try {
        if (o.status === 'created') await db.from('subscriptions').update({ status: 'expired' }).eq('razorpay_subscription_id', o.razorpay_subscription_id);
        else await cancelSubscription(o.razorpay_subscription_id!, false);
      } catch (_e) { /* agle event me dobara */ }
    }
  }
  return json({ ok: true });
});
