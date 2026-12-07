import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { DbClient } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';

const businessInputSchema = z.object({
  name: z.string().min(1).max(160),
  keywords: z.array(z.string()).default([]),
  exclude_words: z.array(z.string()).default([]),
  sources: z.array(z.string()).default(['GEM']),
  business_types: z.array(z.string()).optional(),
  max_value_lakh: z.coerce.number().nullable().optional(),
  turnover_lakh: z.coerce.number().nullable().optional(),
  turnover_y1: z.coerce.number().nullable().optional(),
  experience_years: z.coerce.number().nullable().optional(),
  is_mse: z.boolean().optional(),
  msme_category: z.string().max(40).nullable().optional(),
  is_startup: z.boolean().optional(),
  dpiit_number: z.string().max(60).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  legal_name: z.string().max(200).nullable().optional(),
  contact_person: z.string().max(160).nullable().optional(),
  firm_type: z.string().max(60).nullable().optional(),
  gstin: z.string().max(30).nullable().optional(),
  pan: z.string().max(20).nullable().optional(),
  udyam: z.string().max(40).nullable().optional(),
  city: z.string().max(80).nullable().optional(),
  state: z.string().max(80).nullable().optional(),
  pincode: z.string().max(12).nullable().optional(),
  whatsapp: z.string().max(20).nullable().optional(),
  products: z.string().max(2000).nullable().optional(),
  certifications: z.array(z.string()).optional(),
  past_orders: z.array(z.record(z.unknown())).optional(),
});

const serviceRequestSchema = z.object({
  service_code: z.string().min(1).max(60),
  business_id: z.string().uuid(),
  tender_id: z.string().uuid().nullable().optional(),
  customer_note: z.string().max(1000).nullable().optional(),
});

export function registerAppDataRoutes(app: FastifyInstance, db: DbClient) {
  app.get('/api/app-settings', async (_req, reply) => {
    const res = await db.query<{ key: string; value: unknown }>(
      `select key, value from public.app_settings`,
    );
    const settings: Record<string, unknown> = {};
    for (const r of res.rows) {
      settings[r.key] = r.value;
    }
    return reply.send({ settings });
  });

  app.get('/api/businesses', { preHandler: requireAuth }, async (req, reply) => {
    const res = await db.query(
      `select * from public.businesses
       where active = true and (owner_id = $1 or user_id = $1)
       order by created_at asc`,
      [req.authUser!.id],
    );
    return reply.send({ items: res.rows });
  });

  app.post('/api/businesses', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = businessInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid business payload' });
    }
    const d = parsed.data;
    const res = await db.query(
      `insert into public.businesses
         (owner_id, user_id, name, keywords, exclude_words, sources,
          max_value_lakh, turnover_lakh, experience_years, is_mse, is_startup, notes,
          legal_name, firm_type, gstin, pan, udyam, city, state, pincode, whatsapp, products, active)
       values
         ($1, $1, $2, $3, $4, $5,
          $6, $7, $8, $9, $10, $11,
          $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, true)
       returning *`,
      [
        req.authUser!.id,
        d.name,
        d.keywords,
        d.exclude_words,
        d.sources,
        d.max_value_lakh ?? null,
        d.turnover_lakh ?? null,
        d.experience_years ?? null,
        Boolean(d.is_mse),
        Boolean(d.is_startup),
        d.notes ?? null,
        d.legal_name ?? null,
        d.firm_type ?? null,
        d.gstin ?? null,
        d.pan ?? null,
        d.udyam ?? null,
        d.city ?? null,
        d.state ?? null,
        d.pincode ?? null,
        d.whatsapp ?? null,
        d.products ?? null,
      ],
    );
    return reply.code(201).send({ item: res.rows[0] });
  });

  app.patch('/api/businesses/:id', { preHandler: requireAuth }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const parsed = businessInputSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid business update', details: parsed.error.flatten().fieldErrors });
    }
    const d = parsed.data;
    const res = await db.query(
      `update public.businesses
       set name = coalesce($3, name),
           keywords = coalesce($4, keywords),
           exclude_words = coalesce($5, exclude_words),
           sources = coalesce($6, sources),
           max_value_lakh = coalesce($7, max_value_lakh),
           turnover_lakh = coalesce($8, turnover_lakh),
           experience_years = coalesce($9, experience_years),
           is_mse = coalesce($10, is_mse),
           is_startup = coalesce($11, is_startup),
           notes = coalesce($12, notes),
           legal_name = coalesce($13, legal_name),
           firm_type = coalesce($14, firm_type),
           gstin = coalesce($15, gstin),
           pan = coalesce($16, pan),
           udyam = coalesce($17, udyam),
           city = coalesce($18, city),
           state = coalesce($19, state),
           pincode = coalesce($20, pincode),
           whatsapp = coalesce($21, whatsapp),
           products = coalesce($22, products),
           contact_person = coalesce($23, contact_person),
           business_types = coalesce($24, business_types),
           turnover_y1 = coalesce($25, turnover_y1),
           msme_category = coalesce($26, msme_category),
           dpiit_number = coalesce($27, dpiit_number),
           certifications = coalesce($28, certifications),
           past_orders = coalesce($29::jsonb, past_orders)
       where id = $1 and (owner_id = $2 or user_id = $2)
       returning *`,
      [
        id,
        req.authUser!.id,
        d.name ?? null,
        d.keywords ?? null,
        d.exclude_words ?? null,
        d.sources ?? null,
        d.max_value_lakh ?? null,
        d.turnover_lakh ?? null,
        d.experience_years ?? null,
        d.is_mse ?? null,
        d.is_startup ?? null,
        d.notes ?? null,
        d.legal_name ?? null,
        d.firm_type ?? null,
        d.gstin ?? null,
        d.pan ?? null,
        d.udyam ?? null,
        d.city ?? null,
        d.state ?? null,
        d.pincode ?? null,
        d.whatsapp ?? null,
        d.products ?? null,
        d.contact_person ?? null,
        d.business_types ?? null,
        d.turnover_y1 ?? null,
        d.msme_category ?? null,
        d.dpiit_number ?? null,
        d.certifications ?? null,
        d.past_orders !== undefined ? JSON.stringify(d.past_orders) : null,
      ],
    );
    if (!res.rows[0]) return reply.code(404).send({ error: 'Business not found' });
    return reply.send({ item: res.rows[0] });
  });

  app.delete('/api/businesses/:id', { preHandler: requireAuth }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    await db.query(
      `update public.businesses set active = false where id = $1 and (owner_id = $2 or user_id = $2)`,
      [id, req.authUser!.id],
    );
    return reply.send({ ok: true });
  });

  app.get('/api/plans', async (_req, reply) => {
    const res = await db.query(
      `select code, tier, name_hi, name_en, price_inr, billing, client_limit, keyword_limit,
              feat_summary, feat_score, feat_corrigendum, sort
       from public.plans
       where active = true
       order by sort asc`,
    );
    return reply.send({ items: res.rows });
  });

  app.get('/api/services', async (_req, reply) => {
    const res = await db.query(
      `select * from public.services where active = true order by sort asc`,
    );
    return reply.send({ items: res.rows });
  });

  app.get('/api/service-requests', { preHandler: requireAuth }, async (req, reply) => {
    const res = await db.query(
      `select sr.*, s.name_hi as service_name_hi, s.name_en as service_name_en, b.name as business_name
       from public.service_requests sr
       left join public.services s on s.code = sr.service_code
       left join public.businesses b on b.id = sr.business_id
       where sr.requested_by = $1
       order by sr.created_at desc`,
      [req.authUser!.id],
    );
    return reply.send({ items: res.rows });
  });

  app.post('/api/service-requests', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = serviceRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid service request payload' });
    }
    const d = parsed.data;
    const res = await db.query(
      `insert into public.service_requests (service_code, business_id, tender_id, requested_by, customer_note)
       values ($1, $2, $3, $4, $5)
       returning *`,
      [d.service_code, d.business_id, d.tender_id ?? null, req.authUser!.id, d.customer_note ?? null],
    );
    return reply.code(201).send({ item: res.rows[0] });
  });
}
