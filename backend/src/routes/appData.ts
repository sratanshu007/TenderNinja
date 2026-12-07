import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env, getEnvPlans } from '../config/env.js';
import type { DbClient } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { razorpayRequest } from '../services/billing/razorpay.js';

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
    const envPlans = getEnvPlans();
    return reply.send({ items: envPlans });
  });

  app.post('/api/billing/razorpay-link', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = z.object({ plan_code: z.string().min(1).max(60) }).safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'plan_code is required' });

    const plan = getEnvPlans().find((p) => p.code === parsed.data.plan_code);
    if (!plan) return reply.code(404).send({ error: 'Plan not found' });

    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      if (env.RAZORPAY_PAYMENT_URL.trim()) {
        return reply.send({ url: env.RAZORPAY_PAYMENT_URL.trim(), plan });
      }
      return reply.code(400).send({
        error: 'Razorpay is not configured yet. Set RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET or RAZORPAY_PAYMENT_URL in backend .env.',
      });
    }

    const profRes = await db.query<{ full_name: string | null; phone: string | null }>(
      `select full_name, phone from public.profiles where id = $1 limit 1`,
      [req.authUser!.id],
    );
    const prof = profRes.rows[0];
    const phoneDigits = (prof?.phone ?? '').replace(/\D/g, '');
    const contact = phoneDigits.length >= 10 ? `+91${phoneDigits.slice(-10)}` : undefined;

    const link = await razorpayRequest<{ id: string; short_url: string }>('/payment_links', 'POST', {
      amount: Math.max(100, Math.round(plan.price_inr * 100)),
      currency: 'INR',
      description: `TenderNinja ${plan.name_en} (${plan.billing})`,
      customer: {
        name: prof?.full_name || 'TenderNinja User',
        ...(contact ? { contact } : {}),
      },
      notes: {
        profile_id: req.authUser!.id,
        plan_code: plan.code,
        tier: plan.tier,
      },
      notify: { sms: false, email: false },
      reminder_enable: false,
    });

    return reply.send({ url: link.short_url, payment_link_id: link.id, plan });
  });

const DEFAULT_SERVICES = [
  { code: 'bid_filing', name_hi: 'बिड सेवा: टेंडर हम भरेंगे', name_en: 'Bid Seva: we file your bid', desc_hi: 'डॉक्युमेंट जांच, तकनीकी और फाइनेंशियल बिड पोर्टल पर अपलोड', desc_en: 'Document check, technical and financial bid uploaded on the portal', price_min: 1599, price_max: 2999, unit_hi: 'प्रति टेंडर', unit_en: 'per tender', icon: 'hand-right-outline', needs_tender: true, sort: 1 },
  { code: 'gem_registration', name_hi: 'GeM सेलर रजिस्ट्रेशन', name_en: 'GeM seller registration', desc_hi: 'GeM पर नया अकाउंट, प्रोफ़ाइल और बैंक वेरिफ़िकेशन', desc_en: 'New GeM account, profile and bank verification', price_min: 999, price_max: 1999, unit_hi: 'एक बार', unit_en: 'one time', icon: 'receipt-outline', needs_tender: false, sort: 2 },
  { code: 'gem_catalog', name_hi: 'GeM प्रोडक्ट कैटलॉग लिस्टिंग', name_en: 'GeM product catalogue listing', desc_hi: 'प्रोडक्ट/सर्विस GeM पर लिस्ट और अप्रूव कराना', desc_en: 'List and get products/services approved on GeM', price_min: 499, price_max: 999, unit_hi: 'प्रति प्रोडक्ट', unit_en: 'per product', icon: 'pricetags-outline', needs_tender: false, sort: 3 },
  { code: 'vendor_assessment', name_hi: 'GeM वेंडर असेसमेंट (OEM)', name_en: 'GeM vendor assessment (OEM)', desc_hi: 'OEM के लिए QCI वेंडर असेसमेंट की तैयारी और फ़ाइलिंग', desc_en: 'Prepare and file the QCI vendor assessment for OEMs', price_min: 2999, price_max: 5999, unit_hi: 'एक बार', unit_en: 'one time', icon: 'shield-checkmark-outline', needs_tender: false, sort: 4 },
  { code: 'dsc', name_hi: 'डिजिटल सिग्नेचर (DSC Class 3)', name_en: 'Digital signature (DSC Class 3)', desc_hi: 'टेंडर के लिए Class 3 DSC, 2 साल वैलिडिटी', desc_en: 'Class 3 DSC for tenders, 2-year validity', price_min: 1499, price_max: 2499, unit_hi: 'एक बार', unit_en: 'one time', icon: 'key-outline', needs_tender: false, sort: 5 },
  { code: 'emd_bg', name_hi: 'EMD / बैंक गारंटी सहायता', name_en: 'EMD / bank guarantee help', desc_hi: 'EMD छूट, बैंक गारंटी फ़ॉर्मेट और बैंक से बात', desc_en: 'EMD exemption, bank guarantee format and bank coordination', price_min: 999, price_max: 2499, unit_hi: 'प्रति टेंडर', unit_en: 'per tender', icon: 'wallet-outline', needs_tender: true, sort: 6 },
  { code: 'price_analysis', name_hi: 'L1 प्राइस एनालिसिस', name_en: 'L1 price analysis', desc_hi: 'पुराने रिज़ल्ट देखकर सही रेट सुझाव', desc_en: 'Suggested rate based on past results', price_min: 999, price_max: 1999, unit_hi: 'प्रति टेंडर', unit_en: 'per tender', icon: 'bar-chart-outline', needs_tender: true, sort: 7 },
  { code: 'iso_cert', name_hi: 'ISO / BIS सर्टिफ़िकेशन सहायता', name_en: 'ISO / BIS certification help', desc_hi: 'ISO 9001, 14001, BIS आदि के लिए कंसल्टिंग', desc_en: 'Consulting for ISO 9001, 14001, BIS and more', price_min: 4999, price_max: 14999, unit_hi: 'प्रति सर्टिफ़िकेट', unit_en: 'per certificate', icon: 'ribbon-outline', needs_tender: false, sort: 8 },
  { code: 'expert_call', name_hi: 'टेंडर एक्सपर्ट से कॉल', name_en: 'Call with a tender expert', desc_hi: '30 मिनट कॉल: शर्तें, डॉक्युमेंट, रणनीति', desc_en: '30-minute call: conditions, documents, strategy', price_min: 499, price_max: 999, unit_hi: 'प्रति कॉल', unit_en: 'per call', icon: 'call-outline', needs_tender: false, sort: 9 },
];

let servicesSeeded = false;
async function ensureDefaultServices(db: DbClient) {
  if (servicesSeeded) return;
  for (const s of DEFAULT_SERVICES) {
    await db.query(
      `insert into public.services (code, name_hi, name_en, desc_hi, desc_en, price_min, price_max, unit_hi, unit_en, icon, needs_tender, sort, active)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, true)
       on conflict (code) do nothing`,
      [s.code, s.name_hi, s.name_en, s.desc_hi, s.desc_en, s.price_min, s.price_max, s.unit_hi, s.unit_en, s.icon, s.needs_tender, s.sort],
    );
  }
  servicesSeeded = true;
}

  app.get('/api/services', async (_req, reply) => {
    await ensureDefaultServices(db).catch(() => null);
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
    try {
      await ensureDefaultServices(db);
    } catch (err) {
      req.log.warn({ err }, 'ensureDefaultServices failed');
    }

    // Verify business belongs to user (or exists)
    const bizRes = await db.query<{ id: string }>(
      `select id from public.businesses where id = $1 limit 1`,
      [d.business_id],
    );
    if (!bizRes.rows[0]) {
      return reply.code(400).send({ error: 'Business profile not found. Please save your business profile first.' });
    }

    // Ensure tender_id exists in public.tenders if provided, otherwise null to avoid FK 500
    let validTenderId: string | null = null;
    if (d.tender_id) {
      const tRes = await db.query<{ id: string }>(`select id from public.tenders where id = $1 limit 1`, [d.tender_id]);
      if (tRes.rows[0]) validTenderId = tRes.rows[0].id;
    }

    // Ensure service_code exists in public.services
    const svcRes = await db.query<{ code: string }>(`select code from public.services where code = $1 limit 1`, [d.service_code]);
    if (!svcRes.rows[0]) {
      return reply.code(400).send({ error: `Unknown service: ${d.service_code}` });
    }

    const res = await db.query(
      `insert into public.service_requests (service_code, business_id, tender_id, requested_by, customer_note)
       values ($1, $2, $3, $4, $5)
       returning *`,
      [d.service_code, d.business_id, validTenderId, req.authUser!.id, d.customer_note ?? null],
    );
    return reply.code(201).send({ item: res.rows[0] });
  });
}
