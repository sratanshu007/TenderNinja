import type { FastifyInstance } from 'fastify';
import { getEnvPlans } from '../config/env.js';
import type { DbClient } from '../db/pool.js';
import { verifyRazorpaySignature } from '../services/billing/razorpay.js';

export function registerWebhookRoutes(app: FastifyInstance, db: DbClient) {
  app.post('/api/webhooks/razorpay', async (req, reply) => {
    const sig = String(req.headers['x-razorpay-signature'] || '');
    const rawBody = JSON.stringify(req.body ?? {});

    if (!verifyRazorpaySignature(rawBody, sig)) {
      return reply.code(401).send({ error: 'Invalid Razorpay webhook signature' });
    }

    const body = (req.body ?? {}) as {
      event?: string;
      payload?: {
        payment?: {
          entity?: { id?: string; order_id?: string; amount?: number; status?: string; notes?: Record<string, string> };
        };
        payment_link?: {
          entity?: { id?: string; status?: string; notes?: Record<string, string> };
        };
      };
    };
    const payEntity = body.payload?.payment?.entity;
    const linkEntity = body.payload?.payment_link?.entity;
    const eventId = `${body.event || 'unknown'}:${payEntity?.id || linkEntity?.id || Date.now()}`;

    // Idempotency check
    const existing = await db.query<{ event_id: string }>(
      `select event_id from public.webhook_events where event_id = $1`,
      [eventId],
    );
    if (existing.rows[0]) {
      return reply.send({ ok: true, duplicate: true });
    }

    await db.query(
      `insert into public.webhook_events (event_id, source, payload) values ($1, 'razorpay', $2) on conflict (event_id) do nothing`,
      [eventId, JSON.stringify(body)],
    ).catch(() => null);

    const notes = payEntity?.notes ?? linkEntity?.notes ?? {};
    const profileId = notes.profile_id;
    const planCode = notes.plan_code;
    const isPaidEvent =
      body.event === 'payment.captured' ||
      body.event === 'order.paid' ||
      body.event === 'payment_link.paid';

    if (isPaidEvent && profileId && planCode) {
      const plan = getEnvPlans().find((p) => p.code === planCode);
      if (plan) {
        await db.query(`
          create table if not exists public.invoices (
            id uuid primary key default gen_random_uuid(),
            invoice_number text unique not null,
            profile_id uuid not null references public.profiles(id) on delete cascade,
            plan_code text not null,
            plan_name text not null,
            amount_inr integer not null,
            razorpay_order_id text,
            razorpay_payment_id text,
            status text not null default 'paid',
            created_at timestamptz not null default now()
          )
        `);
        const paymentId = payEntity?.id || linkEntity?.id || eventId;
        const orderId = payEntity?.order_id || notes.order_id || linkEntity?.id || paymentId;
        const dupInv = await db.query(
          `select id from public.invoices where razorpay_payment_id = $1 limit 1`,
          [paymentId],
        );
        if (!dupInv.rows[0]) {
          const days = plan.billing === 'yearly' ? 365 : 30;
          const periodEnd = new Date(Date.now() + days * 86400_000).toISOString();
          await db.query(
            `insert into public.subscriptions (profile_id, tier, status, plan_code, current_period_end, client_limit, cancel_at_period_end)
             values ($1, $2, 'active', $3, $4, $5, false)`,
            [profileId, plan.tier, plan.code, periodEnd, plan.client_limit],
          );
          const invNo = `TN-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;
          await db.query(
            `insert into public.invoices (invoice_number, profile_id, plan_code, plan_name, amount_inr, razorpay_order_id, razorpay_payment_id, status)
             values ($1, $2, $3, $4, $5, $6, $7, 'paid')`,
            [invNo, profileId, plan.code, plan.name_en, Math.round(plan.price_inr), orderId, paymentId],
          );
          await db.query(
            `insert into public.notifications (profile_id, type, channel, status, payload)
             values ($1, 'payment_success', 'in_app', 'sent', $2::jsonb)`,
            [
              profileId,
              JSON.stringify({
                title: 'Payment Successful! 🎉',
                body: `Your ${plan.name_en} plan (₹${plan.price_inr}) is now active. Invoice ${invNo} is ready.`,
                invoice_number: invNo,
                plan_code: plan.code,
              }),
            ],
          );
        }
      }
    }

    return reply.send({ ok: true });
  });
}
