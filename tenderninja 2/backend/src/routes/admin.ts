
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { DbClient } from '../db/pool.js';
import { requireAdmin } from '../middleware/auth.js';
import { sendPushNotification } from '../services/notifications/fcm.js';
import { getOrParseTenderDetails } from '../services/tenders/pdfService.js';

const broadcastSchema = z.object({
  title: z.string().min(2).max(120),
  body: z.string().min(2).max(500),
  target: z.enum(['all', 'msme', 'consultant']).default('all'),
});

const patchServiceReqSchema = z.object({
  status: z.enum(['new', 'contacted', 'in_progress', 'done', 'cancelled']).optional(),
  quoted_inr: z.number().int().nonnegative().nullable().optional(),
  customer_note: z.string().max(1000).nullable().optional(),
});

async function computeAdminStats(db: DbClient) {
  const [usersRes, subsRes, activityRes, svcRes, fbRes] = await Promise.all([
    db.query<{ total: string; consultants: string }>(
      `select count(*) as total,
              count(*) filter (where role = 'consultant') as consultants
       from public.profiles`,
    ),
    db.query<{ trial: string; paid: string; mrr: string }>(
      `select count(*) filter (where s.status = 'trialing' and s.current_period_end > now()) as trial,
              count(*) filter (where s.status = 'active' and s.current_period_end > now()) as paid,
              coalesce(sum(case
                when s.status = 'active' and s.current_period_end > now() then
                  case when pl.billing = 'yearly' then coalesce(pl.price_inr, 0) / 12 else coalesce(pl.price_inr, 0) end
                else 0 end), 0) as mrr
       from public.subscriptions s
       left join public.plans pl on pl.code = s.plan_code`,
    ),
    db.query<{ tenders_today: string; matches_today: string; alerts_today: string }>(
      `select
         (select count(*) from public.tenders where created_at > now() - interval '24 hours') as tenders_today,
         (select count(*) from public.matches where created_at > now() - interval '24 hours') as matches_today,
         (select count(*) from public.notifications where created_at > now() - interval '24 hours') as alerts_today`,
    ),
    db.query<{ open_count: string; support_open: string }>(
      `select
         (select count(*) from public.service_requests where status in ('new', 'contacted', 'in_progress')) as open_count,
         (select count(*) from public.support_requests where status in ('open', 'in_progress', 'escalated', 'waiting_for_user')) as support_open`,
    ),
    db.query<{ up: string; down: string }>(
      `select count(*) filter (where feedback = 1) as up,
              count(*) filter (where feedback = -1) as down
       from public.matches`,
    ),
  ]);

  return {
    users: Number(usersRes.rows[0]?.total ?? 0),
    consultants: Number(usersRes.rows[0]?.consultants ?? 0),
    trial: Number(subsRes.rows[0]?.trial ?? 0),
    paid: Number(subsRes.rows[0]?.paid ?? 0),
    mrr: Math.round(Number(subsRes.rows[0]?.mrr ?? 0)),
    tenders_today: Number(activityRes.rows[0]?.tenders_today ?? 0),
    matches_today: Number(activityRes.rows[0]?.matches_today ?? 0),
    alerts_today: Number(activityRes.rows[0]?.alerts_today ?? 0),
    services_open: Number(svcRes.rows[0]?.open_count ?? 0),
    support_open: Number(svcRes.rows[0]?.support_open ?? 0),
    feedback_up: Number(fbRes.rows[0]?.up ?? 0),
    feedback_down: Number(fbRes.rows[0]?.down ?? 0),
  };
}

export function registerAdminRoutes(app: FastifyInstance, db: DbClient) {
  app.get('/api/admin/stats', { preHandler: requireAdmin }, async (_req, reply) => {
    const stats = await computeAdminStats(db);
    return reply.send(stats);
  });

  app.get('/api/admin/overview', { preHandler: requireAdmin }, async (_req, reply) => {
    const [stats, serviceReqs, supportReqs, recentUsers, recentSubs, runLogs] = await Promise.all([
      computeAdminStats(db),
      db.query(
        `select sr.id, sr.service_code, sr.status, sr.quoted_inr, sr.customer_note, sr.created_at,
                s.name_en as service_name, b.name as business_name, b.whatsapp,
                p.phone as user_phone, t.title as tender_title
         from public.service_requests sr
         left join public.services s on s.code = sr.service_code
         left join public.businesses b on b.id = sr.business_id
         left join public.profiles p on p.id = sr.requested_by
         left join public.tenders t on t.id = sr.tender_id
         order by sr.created_at desc limit 15`,
      ),
      db.query(
        `select sr.id, sr.ticket_number, sr.subject, sr.category, sr.priority, sr.status, sr.created_at,
                p.phone as user_phone, p.full_name as user_name
         from public.support_requests sr
         left join public.profiles p on p.id = sr.profile_id
         order by sr.created_at desc limit 15`,
      ),
      db.query(
        `select p.id, p.phone, p.full_name, p.role, p.language, p.onboarded, p.created_at,
                (select count(*) from public.businesses b where b.owner_id = p.id and b.active = true) as businesses_count
         from public.profiles p
         order by p.created_at desc limit 20`,
      ),
      db.query(
        `select s.id, s.profile_id, s.tier, s.status, s.plan_code, s.current_period_end, s.created_at,
                p.phone as user_phone, p.full_name as user_name, pl.price_inr
         from public.subscriptions s
         left join public.profiles p on p.id = s.profile_id
         left join public.plans pl on pl.code = s.plan_code
         order by s.created_at desc limit 15`,
      ),
      db.query(`select * from public.run_logs order by started_at desc limit 8`),
    ]);

    return reply.send({
      stats,
      service_requests: serviceReqs.rows,
      support_requests: supportReqs.rows,
      recent_users: recentUsers.rows,
      recent_subscriptions: recentSubs.rows,
      run_logs: runLogs.rows,
    });
  });

  app.get('/api/admin/customers', { preHandler: requireAdmin }, async (_req, reply) => {
    const res = await db.query(
      `select p.id, p.phone, p.full_name, p.role, p.language, p.onboarded, p.created_at,
              (select count(*) from public.businesses b where b.owner_id = p.id and b.active = true) as businesses_count,
              (select max(s.created_at) from public.user_sessions s where s.profile_id = p.id) as last_login_at,
              sub.tier, sub.status as sub_status, sub.plan_code, sub.current_period_end
       from public.profiles p
       left join lateral (
         select tier, status, plan_code, current_period_end
         from public.subscriptions
         where profile_id = p.id
         order by current_period_end desc
         limit 1
       ) sub on true
       order by p.created_at desc
       limit 200`,
    );
    return reply.send({ items: res.rows });
  });

  app.get('/api/admin/payments', { preHandler: requireAdmin }, async (_req, reply) => {
    const [subs, webhooks] = await Promise.all([
      db.query(
        `select s.id, s.profile_id, s.tier, s.status, s.plan_code, s.razorpay_subscription_id,
                s.current_period_end, s.cancel_at_period_end, s.created_at,
                p.phone as user_phone, p.full_name as user_name,
                pl.name_en as plan_name, pl.price_inr, pl.billing
         from public.subscriptions s
         left join public.profiles p on p.id = s.profile_id
         left join public.plans pl on pl.code = s.plan_code
         order by s.created_at desc
         limit 200`,
      ),
      db.query(
        `select event_id, source, processed_at
         from public.webhook_events
         order by processed_at desc
         limit 50`,
      ),
    ]);
    return reply.send({ subscriptions: subs.rows, webhook_events: webhooks.rows });
  });

  app.get('/api/admin/service-requests', { preHandler: requireAdmin }, async (req, reply) => {
    const { status } = req.query as { status?: string };
    const where = status && status !== 'all' ? `where sr.status = $1` : '';
    const params = status && status !== 'all' ? [status] : [];
    const res = await db.query(
      `select sr.*, s.name_en as service_name, s.price_min, s.price_max,
              b.name as business_name, b.whatsapp, b.city, b.gstin,
              p.phone as user_phone, p.full_name as user_name,
              t.title as tender_title, t.external_id as tender_external_id
       from public.service_requests sr
       left join public.services s on s.code = sr.service_code
       left join public.businesses b on b.id = sr.business_id
       left join public.profiles p on p.id = sr.requested_by
       left join public.tenders t on t.id = sr.tender_id
       ${where}
       order by sr.created_at desc
       limit 200`,
      params,
    );
    return reply.send({ items: res.rows });
  });

  app.patch('/api/admin/service-requests/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const parsed = patchServiceReqSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid service request update' });
    const d = parsed.data;
    const res = await db.query(
      `update public.service_requests
       set status = coalesce($2, status),
           quoted_inr = coalesce($3, quoted_inr),
           customer_note = coalesce($4, customer_note),
           updated_at = now()
       where id = $1
       returning *`,
      [id, d.status ?? null, d.quoted_inr ?? null, d.customer_note ?? null],
    );
    if (!res.rows[0]) return reply.code(404).send({ error: 'Service request not found' });
    return reply.send({ item: res.rows[0] });
  });

  app.get('/api/admin/services', { preHandler: requireAdmin }, async (_req, reply) => {
    const res = await db.query(`select * from public.services order by sort asc`);
    return reply.send({ items: res.rows });
  });

  app.post('/api/admin/services', { preHandler: requireAdmin }, async (req, reply) => {
    const schema = z.object({
      code: z.string().min(2).max(60),
      name_en: z.string().min(2).max(160),
      name_hi: z.string().min(2).max(160),
      price_min: z.number().int().nonnegative().nullable().optional(),
      price_max: z.number().int().nonnegative().nullable().optional(),
      active: z.boolean().default(true),
      sort: z.number().int().default(20),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid service payload' });
    const d = parsed.data;
    const res = await db.query(
      `insert into public.services (code, name_en, name_hi, price_min, price_max, active, sort)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (code) do update set
         name_en = excluded.name_en,
         name_hi = excluded.name_hi,
         price_min = excluded.price_min,
         price_max = excluded.price_max,
         active = excluded.active
       returning *`,
      [d.code, d.name_en, d.name_hi, d.price_min ?? null, d.price_max ?? null, d.active, d.sort],
    );
    return reply.send({ item: res.rows[0] });
  });

  app.patch('/api/admin/services/:code', { preHandler: requireAdmin }, async (req, reply) => {
    const code = (req.params as { code: string }).code;
    const schema = z.object({
      name_en: z.string().min(1).max(160).optional(),
      name_hi: z.string().min(1).max(160).optional(),
      price_min: z.number().int().nonnegative().nullable().optional(),
      price_max: z.number().int().nonnegative().nullable().optional(),
      active: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid service update' });
    const d = parsed.data;
    const res = await db.query(
      `update public.services
       set name_en = coalesce($2, name_en),
           name_hi = coalesce($3, name_hi),
           price_min = coalesce($4, price_min),
           price_max = coalesce($5, price_max),
           active = coalesce($6, active)
       where code = $1
       returning *`,
      [code, d.name_en ?? null, d.name_hi ?? null, d.price_min ?? null, d.price_max ?? null, d.active ?? null],
    );
    if (!res.rows[0]) return reply.code(404).send({ error: 'Service not found' });
    return reply.send({ item: res.rows[0] });
  });

  app.get('/api/admin/tenders', { preHandler: requireAdmin }, async (_req, reply) => {
    const [tenders, sources] = await Promise.all([
      db.query(`select * from public.tenders order by created_at desc limit 100`),
      db.query(
        `select
           source_code as code,
           enabled,
           display_name,
           last_success_at as last_ok_at,
           last_error
         from public.tender_sources_health
         order by source_code asc`,
      ),
    ]);
    return reply.send({ items: tenders.rows, sources: sources.rows });
  });

  app.get('/api/admin/tenders/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    let [tenderRes, matchesRes] = await Promise.all([
      db.query<{ id: string; extraction_status?: string | null }>(`select * from public.tenders where id = $1 limit 1`, [id]),
      db.query(
        `select m.id, m.verdict, m.score, m.status, b.name as business_name, p.phone as user_phone
         from public.matches m
         left join public.businesses b on b.id = m.business_id
         left join public.profiles p on p.id = b.owner_id
         where m.tender_id = $1
         order by m.score desc nulls last
         limit 50`,
        [id],
      ),
    ]);
    if (!tenderRes.rows[0]) return reply.code(404).send({ error: 'Tender not found' });

    if (tenderRes.rows[0].extraction_status !== 'parsed') {
      await getOrParseTenderDetails(db, id, { userId: req.authUser!.id }).catch(() => null);
      tenderRes = await db.query(`select * from public.tenders where id = $1 limit 1`, [id]);
    }

    return reply.send({ tender: tenderRes.rows[0], matches: matchesRes.rows });
  });

  app.get('/api/admin/plans', { preHandler: requireAdmin }, async (_req, reply) => {
    const res = await db.query(`select * from public.plans order by sort asc`);
    return reply.send({ items: res.rows });
  });

  app.post('/api/admin/plans', { preHandler: requireAdmin }, async (req, reply) => {
    const schema = z.object({
      code: z.string().min(2).max(60),
      tier: z.string().min(2).max(40),
      name_hi: z.string().min(1).max(120),
      name_en: z.string().min(1).max(120),
      price_inr: z.number().int().nonnegative(),
      billing: z.enum(['monthly', 'yearly']),
      client_limit: z.number().int().positive().default(1),
      keyword_limit: z.number().int().positive().default(5),
      feat_summary: z.boolean().default(true),
      feat_score: z.boolean().default(true),
      feat_corrigendum: z.boolean().default(true),
      active: z.boolean().default(true),
      sort: z.number().int().default(10),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid plan payload' });
    const d = parsed.data;
    const res = await db.query(
      `insert into public.plans
         (code, tier, name_hi, name_en, price_inr, billing, client_limit, keyword_limit, feat_summary, feat_score, feat_corrigendum, active, sort)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       on conflict (code) do update set
         tier = excluded.tier,
         name_hi = excluded.name_hi,
         name_en = excluded.name_en,
         price_inr = excluded.price_inr,
         billing = excluded.billing,
         client_limit = excluded.client_limit,
         keyword_limit = excluded.keyword_limit,
         feat_summary = excluded.feat_summary,
         feat_score = excluded.feat_score,
         feat_corrigendum = excluded.feat_corrigendum,
         active = excluded.active,
         sort = excluded.sort
       returning *`,
      [d.code, d.tier, d.name_hi, d.name_en, d.price_inr, d.billing, d.client_limit, d.keyword_limit, d.feat_summary, d.feat_score, d.feat_corrigendum, d.active, d.sort],
    );
    return reply.send({ item: res.rows[0] });
  });

  app.get('/api/admin/settings', { preHandler: requireAdmin }, async (_req, reply) => {
    const res = await db.query(`select key, value from public.app_settings order by key asc`);
    return reply.send({ items: res.rows });
  });

  app.patch('/api/admin/settings', { preHandler: requireAdmin }, async (req, reply) => {
    const schema = z.object({
      key: z.string().min(1).max(80),
      value: z.unknown(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid setting payload' });
    await db.query(
      `insert into public.app_settings (key, value)
       values ($1, $2::jsonb)
       on conflict (key) do update set value = excluded.value`,
      [parsed.data.key, JSON.stringify(parsed.data.value ?? null)],
    );
    return reply.send({ ok: true });
  });

  app.get('/api/admin/runs', { preHandler: requireAdmin }, async (_req, reply) => {
    const res = await db.query(`select * from public.run_logs order by started_at desc limit 100`);
    return reply.send({ items: res.rows });
  });

  app.get('/api/admin/customers/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const [prof, biz, sub] = await Promise.all([
      db.query(`select * from public.profiles where id = $1 limit 1`, [id]),
      db.query(`select * from public.businesses where owner_id = $1 order by created_at asc`, [id]),
      db.query(`select * from public.subscriptions where profile_id = $1 order by current_period_end desc limit 5`, [id]),
    ]);
    if (!prof.rows[0]) return reply.code(404).send({ error: 'Customer not found' });
    return reply.send({ profile: prof.rows[0], businesses: biz.rows, subscriptions: sub.rows });
  });

  app.post('/api/admin/broadcast', { preHandler: requireAdmin }, async (req, reply) => {
    const parsed = broadcastSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid broadcast payload' });

    const { title, body, target } = parsed.data;
    const users = await db.query<{ id: string }>(
      target === 'all'
        ? `select id from public.profiles`
        : `select id from public.profiles where role = $1`,
      target === 'all' ? [] : [target],
    );

    const out = await sendPushNotification(db, {
      profileIds: users.rows.map((u) => u.id),
      type: 'broadcast',
      title,
      body,
    });
    return reply.send({ ok: true, recipients: users.rows.length, ...out });
  });
}
