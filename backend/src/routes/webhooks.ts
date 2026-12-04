import type { FastifyInstance } from 'fastify';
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
      payload?: { payment?: { entity?: { id?: string; amount?: number; status?: string; notes?: Record<string, string> } } };
    };
    const eventId = `${body.event || 'unknown'}:${body.payload?.payment?.entity?.id || Date.now()}`;

    // Idempotency check
    const existing = await db.query<{ event_id: string }>(
      `select event_id from public.webhook_events where event_id = $1`,
      [eventId],
    );
    if (existing.rows[0]) {
      return reply.send({ ok: true, duplicate: true });
    }

    await db.query(
      `insert into public.webhook_events (event_id, provider, payload) values ($1, 'razorpay', $2)`,
      [eventId, JSON.stringify(body)],
    );

    return reply.send({ ok: true });
  });
}
