import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env, getEnvPlans, type EnvPlan } from '../config/env.js';
import type { DbClient } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { razorpayRequest, verifyRazorpaySignature } from '../services/billing/razorpay.js';
import {
  consumeTrialKeywordChange,
  evaluateKeywordChange,
  getKeywordPolicy,
  normalizeKeywords,
} from '../services/billing/keywordPolicy.js';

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
    d.keywords = normalizeKeywords(d.keywords);

    // Keyword plan rules. On the free trial, deleting a business and creating a new one must not
    // hand out a fresh set of keywords, so the new keywords are compared with the user's latest one.
    const policy = await getKeywordPolicy(db, req.authUser!.id);
    let previousKeywords: string[] = [];
    if (policy.isTrial) {
      const prev = await db.query<{ keywords: string[] | null }>(
        `select keywords from public.businesses where owner_id = $1 order by created_at desc limit 1`,
        [req.authUser!.id],
      );
      previousKeywords = prev.rows[0]?.keywords ?? [];
    }
    const verdict = evaluateKeywordChange({ policy, current: previousKeywords, next: d.keywords });
    if (!verdict.ok) return reply.code(verdict.status).send({ error: verdict.error });
    if (verdict.consumesChange && !(await consumeTrialKeywordChange(db, req.authUser!.id))) {
      return reply.code(403).send({ error: 'Free trial keywords are locked: you have already used your one keyword change.' });
    }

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

    if (d.keywords !== undefined) {
      const cur = await db.query<{ keywords: string[] | null }>(
        `select keywords from public.businesses where id = $1 and (owner_id = $2 or user_id = $2)`,
        [id, req.authUser!.id],
      );
      if (!cur.rows[0]) return reply.code(404).send({ error: 'Business not found' });
      d.keywords = normalizeKeywords(d.keywords);
      const policy = await getKeywordPolicy(db, req.authUser!.id);
      const verdict = evaluateKeywordChange({ policy, current: cur.rows[0].keywords ?? [], next: d.keywords });
      if (!verdict.ok) return reply.code(verdict.status).send({ error: verdict.error });
      if (verdict.consumesChange && !(await consumeTrialKeywordChange(db, req.authUser!.id))) {
        return reply.code(403).send({ error: 'Free trial keywords are locked: you have already used your one keyword change.' });
      }
    }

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

  let invoicesReady = false;
  async function ensureInvoicesTable() {
    if (invoicesReady) return;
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
    invoicesReady = true;
  }

  async function finalizeVerifiedPayment(opts: {
    profileId: string;
    plan: EnvPlan;
    orderId: string;
    paymentId: string;
  }) {
    await ensureInvoicesTable();
    const existing = await db.query(
      `select * from public.invoices where razorpay_payment_id = $1 or (razorpay_order_id = $2 and status = 'paid') limit 1`,
      [opts.paymentId, opts.orderId],
    );
    if (existing.rows[0]) {
      return existing.rows[0];
    }

    const days = opts.plan.billing === 'yearly' ? 365 : 30;
    const periodEnd = new Date(Date.now() + days * 86400_000).toISOString();

    await db.query(
      `insert into public.subscriptions (profile_id, tier, status, plan_code, current_period_end, client_limit, cancel_at_period_end)
       values ($1, $2, 'active', $3, $4, $5, false)`,
      [opts.profileId, opts.plan.tier, opts.plan.code, periodEnd, opts.plan.client_limit],
    );

    const invNo = `TN-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;
    const invRes = await db.query(
      `insert into public.invoices (invoice_number, profile_id, plan_code, plan_name, amount_inr, razorpay_order_id, razorpay_payment_id, status)
       values ($1, $2, $3, $4, $5, $6, $7, 'paid')
       returning *`,
      [invNo, opts.profileId, opts.plan.code, opts.plan.name_en, Math.round(opts.plan.price_inr), opts.orderId, opts.paymentId],
    );

    await db.query(
      `insert into public.notifications (profile_id, type, channel, status, payload)
       values ($1, 'payment_success', 'in_app', 'sent', $2::jsonb)`,
      [
        opts.profileId,
        JSON.stringify({
          title: 'Payment Successful! 🎉',
          body: `Your ${opts.plan.name_en} plan (₹${opts.plan.price_inr}) is now active. Invoice ${invNo} is ready.`,
          invoice_number: invNo,
          plan_code: opts.plan.code,
        }),
      ],
    );

    return invRes.rows[0];
  }

  app.get('/api/plans', async (_req, reply) => {
    const envPlans = getEnvPlans();
    return reply.send({ items: envPlans });
  });

  app.post('/api/billing/razorpay-order', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = z.object({ plan_code: z.string().min(1).max(60) }).safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'plan_code is required' });

    const plan = getEnvPlans().find((p) => p.code === parsed.data.plan_code);
    if (!plan) return reply.code(404).send({ error: 'Plan not found' });

    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      if (env.RAZORPAY_PAYMENT_URL.trim()) {
        return reply.send({ mode: 'payment_url', url: env.RAZORPAY_PAYMENT_URL.trim(), plan });
      }
      return reply.code(400).send({
        error: 'Razorpay is not configured yet. Set RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET in backend .env.',
      });
    }

    const profRes = await db.query<{ full_name: string | null; phone: string | null }>(
      `select full_name, phone from public.profiles where id = $1 limit 1`,
      [req.authUser!.id],
    );
    const prof = profRes.rows[0];
    const phoneDigits = (prof?.phone ?? '').replace(/\D/g, '');
    const contact = phoneDigits.length >= 10 ? `+91${phoneDigits.slice(-10)}` : '';
    const amountPaise = Math.max(100, Math.round(plan.price_inr * 100));

    const order = await razorpayRequest<{ id: string; amount: number; currency: string }>('/orders', 'POST', {
      amount: amountPaise,
      currency: 'INR',
      receipt: `tn_${Date.now()}`,
      notes: { profile_id: req.authUser!.id, plan_code: plan.code, tier: plan.tier },
    });

    const link = await razorpayRequest<{ id: string; short_url: string }>('/payment_links', 'POST', {
      amount: amountPaise,
      currency: 'INR',
      description: `TenderNinja ${plan.name_en} (${plan.billing})`,
      customer: {
        name: prof?.full_name || 'TenderNinja User',
        ...(contact ? { contact: `+91${phoneDigits.slice(-10)}` } : {}),
      },
      notes: { profile_id: req.authUser!.id, plan_code: plan.code, order_id: order.id },
      notify: { sms: false, email: false },
      reminder_enable: false,
    }).catch(() => null);

    return reply.send({
      mode: 'order',
      key_id: env.RAZORPAY_KEY_ID,
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      payment_link_url: link?.short_url ?? null,
      payment_link_id: link?.id ?? null,
      customer: { name: prof?.full_name || 'TenderNinja User', contact },
      plan,
    });
  });

  app.post('/api/billing/razorpay-verify', { preHandler: requireAuth }, async (req, reply) => {
    const schema = z.object({
      plan_code: z.string().min(1),
      razorpay_order_id: z.string().min(1),
      razorpay_payment_id: z.string().min(1),
      razorpay_signature: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid verification payload' });

    const { plan_code, razorpay_order_id, razorpay_payment_id, razorpay_signature } = parsed.data;
    const plan = getEnvPlans().find((p) => p.code === plan_code);
    if (!plan) return reply.code(404).send({ error: 'Plan not found' });

    const ok = verifyRazorpaySignature(
      `${razorpay_order_id}|${razorpay_payment_id}`,
      razorpay_signature,
      env.RAZORPAY_KEY_SECRET,
    );
    if (!ok) {
      return reply.code(400).send({ error: 'Payment signature verification failed' });
    }

    const invoice = await finalizeVerifiedPayment({
      profileId: req.authUser!.id,
      plan,
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
    });

    return reply.send({ ok: true, invoice });
  });

  app.get('/api/billing/order-status', { preHandler: requireAuth }, async (req, reply) => {
    const { order_id: orderId, plan_code: planCode, payment_link_id: linkId } = req.query as {
      order_id?: string;
      plan_code?: string;
      payment_link_id?: string;
    };
    if (!planCode) return reply.code(400).send({ error: 'plan_code is required' });
    const plan = getEnvPlans().find((p) => p.code === planCode);
    if (!plan) return reply.code(404).send({ error: 'Plan not found' });

    if (linkId && env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET) {
      const linkInfo = await razorpayRequest<{ status: string; payments?: { payment_id: string; status: string }[] }>(
        `/payment_links/${encodeURIComponent(linkId)}`,
      ).catch(() => null);
      const paidPayment = linkInfo?.payments?.find((p) => p.status === 'captured' || p.status === 'authorized');
      if (linkInfo?.status === 'paid' || paidPayment) {
        const invoice = await finalizeVerifiedPayment({
          profileId: req.authUser!.id,
          plan,
          orderId: orderId || linkId,
          paymentId: paidPayment?.payment_id || linkId,
        });
        return reply.send({ paid: true, invoice });
      }
    }

    if (orderId && env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET) {
      const paymentsRes = await razorpayRequest<{ items?: { id: string; status: string }[] }>(
        `/orders/${encodeURIComponent(orderId)}/payments`,
      ).catch(() => ({ items: [] }));
      const captured = paymentsRes.items?.find((p) => p.status === 'captured' || p.status === 'authorized');
      if (captured) {
        const invoice = await finalizeVerifiedPayment({
          profileId: req.authUser!.id,
          plan,
          orderId,
          paymentId: captured.id,
        });
        return reply.send({ paid: true, invoice });
      }
    }

    return reply.send({ paid: false });
  });

  app.get('/api/invoices', { preHandler: requireAuth }, async (req, reply) => {
    await ensureInvoicesTable();
    const res = await db.query(
      `select * from public.invoices where profile_id = $1 order by created_at desc limit 50`,
      [req.authUser!.id],
    );
    return reply.send({ items: res.rows });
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
