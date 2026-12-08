import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../config/env.js';
import type { DbClient } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { buildStructuredGemRecord } from '../services/tenders/gemExtractor.js';
import { getOrParseTenderDetails, type PdfServiceDeps } from '../services/tenders/pdfService.js';

const bidsQuerySchema = z.object({
  keyword: z.string().max(120).optional(),
  bid_type: z.enum(['BID', 'RA']).optional(),
  status: z.string().max(40).optional(),
  category: z.string().max(120).optional(),
  ministry: z.string().max(120).optional(),
  department: z.string().max(120).optional(),
  organisation: z.string().max(120).optional(),
  state: z.string().max(80).optional(),
  city: z.string().max(80).optional(),
  closing_from: z.string().max(40).optional(),
  closing_to: z.string().max(40).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  sort: z.enum(['newest', 'closing_asc', 'closing_desc', 'value_desc']).default('newest'),
});

export function registerGemRoutes(app: FastifyInstance, db: DbClient, pdfDeps: PdfServiceDeps = {}) {
  app.get('/api/gem/health', async (_req, reply) => {
    const [counts, scraperOk] = await Promise.all([
      db.query<{ total: string; parsed: string; pending: string; failed: string }>(
        `select count(*) as total,
                count(*) filter (where extraction_status = 'parsed') as parsed,
                count(*) filter (where extraction_status = 'pending') as pending,
                count(*) filter (where extraction_status = 'failed') as failed
         from public.tenders where source = 'GEM'`,
      ),
      fetch(`${env.SCRAPER_URL.replace(/\/$/, '')}/health`, { signal: AbortSignal.timeout(2500) })
        .then((r) => r.ok)
        .catch(() => false),
    ]);
    const c = counts.rows[0];
    return reply.send({
      ok: true,
      service: 'tenderninja-gem-api',
      scraper_connected: scraperOk,
      bids_total: Number(c?.total ?? 0),
      bids_parsed: Number(c?.parsed ?? 0),
      bids_pending: Number(c?.pending ?? 0),
      bids_failed: Number(c?.failed ?? 0),
    });
  });

  app.get('/api/gem/bids', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = bidsQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid query parameters' });
    const q = parsed.data;

    const conds: string[] = [`source = 'GEM'`, `(end_date is null or end_date > now())`];
    const params: unknown[] = [];
    const addParam = (val: unknown) => {
      params.push(val);
      return `$${params.length}`;
    };

    if (q.keyword) {
      const p = addParam(`%${q.keyword.trim()}%`);
      conds.push(`(title ilike ${p} or external_id ilike ${p} or department ilike ${p} or organisation ilike ${p})`);
    }
    if (q.bid_type === 'RA') conds.push(`external_id like '%/R/%'`);
    if (q.bid_type === 'BID') conds.push(`external_id not like '%/R/%'`);
    if (q.status) conds.push(`extraction_status = ${addParam(q.status)}`);
    if (q.ministry) conds.push(`ministry ilike ${addParam(`%${q.ministry}%`)}`);
    if (q.department) conds.push(`department ilike ${addParam(`%${q.department}%`)}`);
    if (q.organisation) conds.push(`organisation ilike ${addParam(`%${q.organisation}%`)}`);
    if (q.state) conds.push(`location ilike ${addParam(`%${q.state}%`)}`);
    if (q.city) conds.push(`location ilike ${addParam(`%${q.city}%`)}`);
    if (q.category) conds.push(`(raw->>'category') ilike ${addParam(`%${q.category}%`)}`);
    if (q.closing_from) conds.push(`end_date >= ${addParam(q.closing_from)}`);
    if (q.closing_to) conds.push(`end_date <= ${addParam(q.closing_to)}`);

    const orderBy =
      q.sort === 'closing_asc'
        ? 'end_date asc nulls last'
        : q.sort === 'closing_desc'
          ? 'end_date desc nulls last'
          : q.sort === 'value_desc'
            ? 'est_value desc nulls last'
            : 'created_at desc';

    const whereSql = conds.join(' and ');
    const offset = (q.page - 1) * q.limit;

    const [totalRes, rowsRes] = await Promise.all([
      db.query<{ total: string }>(`select count(*) as total from public.tenders where ${whereSql}`, params),
      db.query(
        `select id, source, external_id, title, ministry, department, organisation, location,
                quantity, est_value, emd, end_date, link, extraction_status, created_at
         from public.tenders
         where ${whereSql}
         order by ${orderBy}
         limit ${q.limit} offset ${offset}`,
        params,
      ),
    ]);

    return reply.send({
      page: q.page,
      limit: q.limit,
      total: Number(totalRes.rows[0]?.total ?? 0),
      items: rowsRes.rows,
    });
  });

  app.get('/api/gem/bid/:bidNumber', { preHandler: requireAuth }, async (req, reply) => {
    const rawParam = decodeURIComponent((req.params as { bidNumber: string }).bidNumber).trim();
    const parseFlag = (req.query as { parse?: string } | undefined)?.parse === '1';

    let res = await db.query<Record<string, unknown>>(
      `select * from public.tenders where source = 'GEM' and (external_id = $1 or id::text = $1) limit 1`,
      [rawParam],
    );
    if (!res.rows[0]) return reply.code(404).send({ error: 'GeM bid not found' });

    if (parseFlag && res.rows[0].extraction_status !== 'parsed') {
      await getOrParseTenderDetails(db, String(res.rows[0].id), { userId: req.authUser!.id }, pdfDeps).catch(() => null);
      res = await db.query<Record<string, unknown>>(
        `select * from public.tenders where id = $1 limit 1`,
        [res.rows[0].id],
      );
    }

    return reply.send({
      bid_number: res.rows[0].external_id,
      extraction_status: res.rows[0].extraction_status,
      data: buildStructuredGemRecord(res.rows[0]),
    });
  });

  app.get('/api/gem/bid/:bidNumber/documents', { preHandler: requireAuth }, async (req, reply) => {
    const rawParam = decodeURIComponent((req.params as { bidNumber: string }).bidNumber).trim();
    const tender = await db.query<{ id: string; external_id: string; link: string | null; documents: unknown }>(
      `select id, external_id, link, documents from public.tenders where source = 'GEM' and (external_id = $1 or id::text = $1) limit 1`,
      [rawParam],
    );
    if (!tender.rows[0]) return reply.code(404).send({ error: 'GeM bid not found' });

    const docs = await db.query(
      `select * from public.tender_documents where tender_id = $1 order by created_at asc`,
      [tender.rows[0].id],
    );
    return reply.send({
      bid_number: tender.rows[0].external_id,
      primary_url: tender.rows[0].link,
      required_seller_documents: tender.rows[0].documents ?? [],
      attachments: docs.rows,
    });
  });

  app.get('/api/gem/bid/:bidNumber/corrigenda', { preHandler: requireAuth }, async (req, reply) => {
    const rawParam = decodeURIComponent((req.params as { bidNumber: string }).bidNumber).trim();
    const tender = await db.query<{ id: string; external_id: string }>(
      `select id, external_id from public.tenders where source = 'GEM' and (external_id = $1 or id::text = $1) limit 1`,
      [rawParam],
    );
    if (!tender.rows[0]) return reply.code(404).send({ error: 'GeM bid not found' });

    const rows = await db.query(
      `select * from public.tender_corrigenda where tender_id = $1 order by created_at desc`,
      [tender.rows[0].id],
    );
    return reply.send({ bid_number: tender.rows[0].external_id, items: rows.rows });
  });

  app.get('/api/gem/bid/:bidNumber/results', { preHandler: requireAuth }, async (req, reply) => {
    const rawParam = decodeURIComponent((req.params as { bidNumber: string }).bidNumber).trim();
    const tender = await db.query<{ id: string; external_id: string; raw: Record<string, unknown> | null }>(
      `select id, external_id, raw from public.tenders where source = 'GEM' and (external_id = $1 or id::text = $1) limit 1`,
      [rawParam],
    );
    if (!tender.rows[0]) return reply.code(404).send({ error: 'GeM bid not found' });

    return reply.send({
      bid_number: tender.rows[0].external_id,
      status: 'not_published',
      results: (tender.rows[0].raw as Record<string, unknown> | null)?.evaluation_results ?? null,
    });
  });

  app.get('/api/gem/buyers', { preHandler: requireAuth }, async (_req, reply) => {
    const res = await db.query(
      `select coalesce(organisation, department, ministry, 'Unknown') as buyer,
              ministry, department, organisation, count(*) as active_bids
       from public.tenders
       where source = 'GEM'
       group by 1, 2, 3, 4
       order by count(*) desc
       limit 100`,
    );
    return reply.send({ items: res.rows });
  });

  app.get('/api/gem/categories', { preHandler: requireAuth }, async (_req, reply) => {
    const res = await db.query(
      `select coalesce(raw->>'category', 'Uncategorized') as category, count(*) as active_bids
       from public.tenders
       where source = 'GEM'
       group by 1
       order by count(*) desc
       limit 100`,
    );
    return reply.send({ items: res.rows });
  });
}
