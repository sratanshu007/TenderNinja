import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { DbClient } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';

const tokenSchema = z.object({
  token: z.string().min(10).max(512),
});

export function registerNotificationRoutes(app: FastifyInstance, db: DbClient) {
  app.post('/api/notifications/token', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = tokenSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid push token' });

    await db.query(
      `insert into public.push_tokens (token, profile_id)
       values ($1, $2)
       on conflict (token) do update set profile_id = excluded.profile_id`,
      [parsed.data.token, req.authUser!.id],
    );
    return reply.send({ ok: true });
  });

  app.get('/api/notifications', { preHandler: requireAuth }, async (req, reply) => {
    const rows = await db.query(
      `select n.id, n.business_id, n.type, n.channel, n.status, n.payload, n.created_at
       from public.notifications n
       left join public.businesses b on b.id = n.business_id
       where n.profile_id = $1 or b.owner_id = $1 or b.user_id = $1
       order by n.created_at desc
       limit 100`,
      [req.authUser!.id],
    );
    return reply.send({ items: rows.rows });
  });
}
