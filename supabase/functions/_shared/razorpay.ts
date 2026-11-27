// TenderNinja — Razorpay API helpers (Subscriptions = Autopay: UPI Autopay / e-mandate / card)
import { db, env } from './core.ts';

const BASE = 'https://api.razorpay.com/v1';

export async function rz<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const auth = btoa(`${env('RAZORPAY_KEY_ID')}:${env('RAZORPAY_KEY_SECRET')}`);
  const res = await fetch(BASE + path, {
    method,
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: { description?: string } })?.error?.description ?? `Razorpay HTTP ${res.status}`);
  return data as T;
}

export async function gstPercent(): Promise<number> {
  const { data } = await db.from('app_settings').select('value').eq('key', 'gst_percent').maybeSingle();
  const n = Number(data?.value ?? 18);
  return isFinite(n) ? n : 18;
}

/** Customer jo dega (GST ke saath), paise me */
export const withGstPaise = (priceInr: number, gst: number) => Math.round(priceInr * (1 + gst / 100) * 100);

/** Razorpay me plan banao (Razorpay plans badle nahi ja sakte; price badla to naya plan) */
export async function createRazorpayPlan(plan: { code: string; name_en: string; price_inr: number; billing: string }) {
  const gst = await gstPercent();
  const p = await rz<{ id: string }>('/plans', 'POST', {
    period: plan.billing === 'yearly' ? 'yearly' : 'monthly',
    interval: 1,
    item: {
      name: `TenderNinja ${plan.name_en}`,
      amount: withGstPaise(plan.price_inr, gst),
      currency: 'INR',
      description: `${plan.code} · ₹${plan.price_inr} + ${gst}% GST`,
    },
    notes: { plan_code: plan.code },
  });
  return p.id;
}

/**
 * Autopay subscription banao.
 * Trial chal raha ho to pehla charge trial khatam hone pe (start_at) — customer abhi sirf autopay approve karta hai.
 */
export async function createSubscription(profileId: string, plan: Record<string, unknown>) {
  const { data: subs } = await db.from('subscriptions').select('tier,status,current_period_end')
    .eq('profile_id', profileId).in('status', ['trialing', 'active', 'past_due', 'cancelled'])
    .gt('current_period_end', new Date().toISOString()).order('current_period_end', { ascending: false });
  const trial = (subs ?? []).find((s) => s.tier === 'trial');
  const paid = (subs ?? []).find((s) => s.tier !== 'trial');
  const body: Record<string, unknown> = {
    plan_id: plan.razorpay_plan_id,
    total_count: plan.billing === 'yearly' ? Number(env('RZ_YEARLY_COUNT', '5')) : Number(env('RZ_MONTHLY_COUNT', '60')),
    customer_notify: 1,
    notes: { profile_id: profileId, plan_code: String(plan.code) },
  };
  // Trial bacha hai aur koi paid plan nahi → charge trial ke baad
  if (trial && !paid) {
    const startAt = Math.floor(new Date(trial.current_period_end).getTime() / 1000);
    if (startAt > Math.floor(Date.now() / 1000) + 15 * 60) body.start_at = startAt;
  }
  const sub = await rz<{ id: string; short_url: string; status: string }>('/subscriptions', 'POST', body);
  await db.from('subscriptions').insert({
    profile_id: profileId, plan_code: plan.code, tier: plan.tier, status: 'created',
    current_period_end: new Date().toISOString(), client_limit: plan.client_limit, razorpay_subscription_id: sub.id,
  });
  return { id: sub.id, short_url: sub.short_url, charge_after_trial: !!body.start_at };
}

/** Autopay band karo. atCycleEnd=true: is period ke ant tak plan chalega */
export async function cancelSubscription(rzSubId: string, atCycleEnd = true) {
  await rz(`/subscriptions/${rzSubId}/cancel`, 'POST', { cancel_at_cycle_end: atCycleEnd ? 1 : 0 });
  await db.from('subscriptions').update(atCycleEnd ? { cancel_at_period_end: true } : { status: 'cancelled', current_period_end: new Date().toISOString() })
    .eq('razorpay_subscription_id', rzSubId);
}

/** Profile ke saare chalu autopay */
export async function liveAutopays(profileId: string) {
  const { data } = await db.from('subscriptions').select('id,razorpay_subscription_id,status,plan_code,cancel_at_period_end')
    .eq('profile_id', profileId).not('razorpay_subscription_id', 'is', null).in('status', ['created', 'authenticated', 'active', 'past_due']);
  return data ?? [];
}

/** Naya pay link token (7 din) */
export async function newPayLink(profileId: string) {
  const { data, error } = await db.from('pay_links').insert({ profile_id: profileId }).select('token').single();
  if (error) throw new Error(error.message);
  const { data: s } = await db.from('app_settings').select('value').eq('key', 'web_base_url').maybeSingle();
  const base = String(s?.value ?? env('WEB_BASE_URL', 'https://tenderninja.in')).replace(/\/$/, '');
  return { token: data.token as string, url: `${base}/pay/${data.token}` };
}
