import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env, hasAiKey } from '../config/env.js';
import type { DbClient } from '../db/pool.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { geminiJson } from '../services/ai/gemini.js';
import { evaluateTenderEligibility } from '../services/tenders/eligibilityEngine.js';
import { canFetchNow, gemFetchStatusToday, runDailyGemFetch, runEnrichment } from '../services/tenders/dailyFetch.js';
import {
  assertUserAuthorizedForTenders,
  defaultFetchPdfWithFallback,
  findTenderByIdOrExternal,
  getOrParseTenderDetails,
  PdfHttpError,
  resolveAuthoritativeBidIds,
  verifySignedPdfToken,
  type PdfServiceDeps,
} from '../services/tenders/pdfService.js';
import { normalizeBusinessProfile } from '../services/tenders/profileExtractor.js';

const matchNowSchema = z.object({
  business_id: z.string().uuid(),
});

const toggleSourceSchema = z.object({
  enabled: z.boolean(),
});

const tenderIdParamSchema = z.object({
  id: z.string().min(1).max(100).regex(/^[A-Za-z0-9/_-]+$/),
});

const pdfQuerySchema = z.object({
  parent_id: z.string().regex(/^\d+$/).optional(),
  download: z.enum(['0', '1']).optional(),
  uid: z.string().optional(),
  exp: z.string().optional(),
  sig: z.string().optional(),
});

const detailsQuerySchema = z.object({
  parent_id: z.string().regex(/^\d+$/).optional(),
  require_gemini: z.enum(['0', '1', 'true', 'false']).optional(),
  force: z.enum(['0', '1', 'true', 'false']).optional(),
});

export function registerTenderRoutes(app: FastifyInstance, db: DbClient, pdfDeps: PdfServiceDeps = {}) {
  app.get('/api/tenders/feed', { preHandler: requireAuth }, async (req, reply) => {
    const { business_id: businessId, statuses: rawStatuses } = req.query as { business_id?: string; statuses?: string };
    if (!businessId) return reply.code(400).send({ error: 'business_id is required' });

    const biz = await db.query<{ id: string }>(
      `select id from public.businesses where id = $1 and (owner_id = $2 or user_id = $2)`,
      [businessId, req.authUser!.id],
    );
    if (!biz.rows[0] && req.authUser!.role !== 'admin') {
      return reply.code(403).send({ error: 'Forbidden' });
    }

    const allowedStatuses = new Set(['new', 'interested', 'applied', 'skipped', 'won', 'lost']);
    const statusList = rawStatuses
      ? rawStatuses.split(',').map((s) => s.trim()).filter((s) => allowedStatuses.has(s))
      : [];

    const matches = await db.query(
      statusList.length
        ? `select m.id, m.business_id, m.verdict, m.score, m.reason_hi, m.reason_en,
                  m.status, m.feedback, m.note, m.created_at,
                  row_to_json(t.*) as tenders
           from public.matches m
           join public.tenders t on t.id = m.tender_id
           where m.business_id = $1 and m.status = any($2::text[])
           order by m.updated_at desc nulls last, m.created_at desc
           limit 150`
        : `select m.id, m.business_id, m.verdict, m.score, m.reason_hi, m.reason_en,
                  m.status, m.feedback, m.note, m.created_at,
                  row_to_json(t.*) as tenders
           from public.matches m
           join public.tenders t on t.id = m.tender_id
           where m.business_id = $1
             and m.status <> 'skipped'
             and (t.end_date is null or t.end_date > now())
           order by t.created_at desc, m.score desc nulls last
           limit 150`,
      statusList.length ? [businessId, statusList] : [businessId],
    );

    return reply.send({ items: matches.rows });
  });

  app.get('/api/matches/:id', { preHandler: requireAuth }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const res = await db.query(
      `select m.*, row_to_json(t.*) as tenders, b.owner_id, b.user_id
       from public.matches m
       join public.businesses b on b.id = m.business_id
       join public.tenders t on t.id = m.tender_id
       where m.id = $1 limit 1`,
      [id],
    );
    const row = res.rows[0] as Record<string, unknown> | undefined;
    if (!row) return reply.code(404).send({ error: 'Match not found' });
    if (row.owner_id !== req.authUser!.id && row.user_id !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return reply.code(403).send({ error: 'Forbidden' });
    }
    const subRes = await db.query<{ tier: string; status: string; current_period_end: string }>(
      `select tier, status, current_period_end from public.subscriptions where profile_id = $1 order by current_period_end desc limit 1`,
      [req.authUser!.id],
    );
    const sub = subRes.rows[0];
    const active = Boolean(sub && ['active', 'trialing'].includes(sub.status) && new Date(sub.current_period_end).getTime() > Date.now());
    return reply.send({
      item: row,
      features: { active, tier: sub?.tier || 'trial', summary: true, score: active, corrigendum: active },
    });
  });

  app.patch('/api/matches/:id', { preHandler: requireAuth }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const patchSchema = z.object({
      status: z.enum(['new', 'interested', 'applied', 'skipped', 'won', 'lost']).optional(),
      feedback: z.union([z.literal(-1), z.literal(0), z.literal(1)]).optional(),
      note: z.string().max(2000).nullable().optional(),
    });
    const parsed = patchSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid match update' });
    const own = await db.query<{ owner_id: string; user_id: string | null }>(
      `select b.owner_id, b.user_id from public.matches m join public.businesses b on b.id = m.business_id where m.id = $1 limit 1`,
      [id],
    );
    const b = own.rows[0];
    if (!b) return reply.code(404).send({ error: 'Match not found' });
    if (b.owner_id !== req.authUser!.id && b.user_id !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return reply.code(403).send({ error: 'Forbidden' });
    }
    const d = parsed.data;
    const updated = await db.query(
      `update public.matches
       set status = coalesce($2, status),
           feedback = coalesce($3, feedback),
           note = case when $4::boolean then $5 else note end,
           updated_at = now()
       where id = $1
       returning *`,
      [id, d.status ?? null, d.feedback ?? null, d.note !== undefined, d.note ?? null],
    );
    return reply.send({ item: updated.rows[0] });
  });

  app.post('/api/translate', { preHandler: requireAuth }, async (req, reply) => {
    const body = (req.body ?? {}) as { match_id?: string; lang?: string };
    if (!body.match_id || !body.lang) return reply.code(400).send({ error: 'match_id and lang are required' });
    const res = await db.query<{
      reason_en: string | null;
      reason_hi: string | null;
      summary_en: string | null;
      summary_hi: string | null;
      owner_id: string;
      user_id: string | null;
    }>(
      `select m.reason_en, m.reason_hi, t.summary_en, t.summary_hi, b.owner_id, b.user_id
       from public.matches m
       join public.businesses b on b.id = m.business_id
       join public.tenders t on t.id = m.tender_id
       where m.id = $1 limit 1`,
      [body.match_id],
    );
    const row = res.rows[0];
    if (!row) return reply.code(404).send({ error: 'Match not found' });
    if (row.owner_id !== req.authUser!.id && row.user_id !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return reply.code(403).send({ error: 'Forbidden' });
    }
    const baseReason = row.reason_hi || row.reason_en || null;
    const baseSummary = row.summary_hi || row.summary_en || null;
    if (!hasAiKey() || (!baseReason && !baseSummary)) {
      return reply.send({ reason: baseReason, summary: baseSummary });
    }
    try {
      const out = await geminiJson<{ reason?: string | null; summary?: string | null }>(
        `Translate the provided tender match reason and summary into language code "${body.lang}". Preserve numbers, dates, and bid IDs. Return JSON {"reason":"...","summary":"..."}.`,
        { reason: baseReason, summary: baseSummary },
        { maxTokens: 900 },
      );
      return reply.send({ reason: out.reason ?? baseReason, summary: out.summary ?? baseSummary });
    } catch {
      return reply.send({ reason: baseReason, summary: baseSummary });
    }
  });

  app.post('/api/tenders/match-now', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = matchNowSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid business_id' });

    const bizRes = await db.query<Record<string, unknown>>(
      `select * from public.businesses where id = $1 limit 1`,
      [parsed.data.business_id],
    );
    const bizRow = bizRes.rows[0];
    if (!bizRow || (bizRow.owner_id !== req.authUser!.id && bizRow.user_id !== req.authUser!.id)) {
      return reply.code(403).send({ error: 'Forbidden' });
    }

    const profile = normalizeBusinessProfile(bizRow);

    // GeM is asked for listings at most once a day. If today's fetch has not happened yet
    // (server was down at the scheduled time), start it and wait up to 30 s; it finishes in the background.
    let daily: { fetched_today: boolean; started?: boolean; reason?: string } = { fetched_today: true };
    if (profile.offerings.sources.includes('GEM')) {
      const status = await gemFetchStatusToday(db).catch(() => null);
      const gate = status ? canFetchNow(status) : { allowed: false, reason: 'status_unavailable' };
      daily = { fetched_today: Boolean(status?.okToday), reason: gate.reason };
      if (gate.allowed) {
        const job = runDailyGemFetch(db, { instanceId: `match-now-${process.pid}` }).catch(() => null);
        await Promise.race([job, new Promise((r) => setTimeout(r, 30_000))]);
        daily.started = true;
      }
    }

    const tendersRes = await db.query<{
      id: string;
      source: string;
      title: string;
      department: string | null;
      organisation: string | null;
      ministry: string | null;
      location: string | null;
      est_value: number | null;
      emd: number | null;
      turnover_req_lakh: number | null;
      experience_req_years: number | null;
      mse_exemption: boolean | null;
      startup_exemption: boolean | null;
      mse_preference: boolean | null;
      keywords_hit: string[] | null;
    }>(
      `select id, source, title, department, organisation, ministry, location,
              est_value, emd, turnover_req_lakh, experience_req_years,
              mse_exemption, startup_exemption, mse_preference, keywords_hit
       from public.tenders
       where end_date is null or end_date > now() or created_at > now() - interval '24 hours'
       order by created_at desc limit 250`,
    );

    let matched = 0;
    for (const t of tendersRes.rows) {
      if (!profile.offerings.sources.includes(t.source)) continue;
      const evaluation = evaluateTenderEligibility(profile, {
        id: t.id,
        source: t.source,
        title: t.title,
        department: t.department,
        organisation: t.organisation,
        ministry: t.ministry,
        location: t.location,
        estValueRs: t.est_value,
        emdRs: t.emd,
        turnoverReqLakh: t.turnover_req_lakh,
        experienceReqYears: t.experience_req_years,
        mseExemption: t.mse_exemption,
        startupExemption: t.startup_exemption,
        msePreference: t.mse_preference,
        keywordsHit: t.keywords_hit ?? [],
      });

      if (!evaluation || evaluation.verdict === 'not_eligible') continue;

      await db.query(
        `insert into public.matches (business_id, tender_id, verdict, score, reason_hi, reason_en)
         values ($1, $2, $3, $4, $5, $6)
         on conflict (business_id, tender_id) do update
           set verdict = excluded.verdict,
               score = excluded.score,
               reason_hi = excluded.reason_hi,
               reason_en = excluded.reason_en`,
        [
          profile.id,
          t.id,
          evaluation.verdict,
          evaluation.score,
          evaluation.reasonHi,
          evaluation.reasonEn,
        ],
      );
      matched++;
    }

    await db.query(`update public.businesses set last_matched_at = now() where id = $1`, [profile.id]);
    return reply.send({ ok: true, matched, gem_fetch: daily });
  });

  if (env.NODE_ENV === 'development') {
    app.post('/api/tenders/dev-match', async (req, reply) => {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const profile = normalizeBusinessProfile({
        id: String(b.id || 'dev-biz-1'),
        name: String(b.name || 'Dev Business'),
        keywords: Array.isArray(b.keywords) ? b.keywords : [],
        exclude_words: Array.isArray(b.exclude_words) ? b.exclude_words : [],
        sources: Array.isArray(b.sources) ? b.sources : ['GEM'],
        turnover_lakh: b.turnover_lakh ?? null,
        experience_years: b.experience_years ?? null,
        max_value_lakh: b.max_value_lakh ?? null,
        is_mse: Boolean(b.is_mse),
        is_startup: Boolean(b.is_startup),
        products: b.products ?? null,
        certifications: Array.isArray(b.certifications) ? b.certifications : [],
        past_orders: Array.isArray(b.past_orders) ? b.past_orders : [],
      });

      // dev too: GeM listings only via the once-a-day fetch
      await runDailyGemFetch(db, { instanceId: `dev-match-${process.pid}`, enrich: false }).catch(() => null);

      const tendersRes = await db.query<{
        id: string;
        source: string;
        external_id: string;
        title: string;
        ministry: string | null;
        department: string | null;
        organisation: string | null;
        location: string | null;
        quantity: string | null;
        end_date: string | null;
        est_value: number | null;
        emd: number | null;
        turnover_req_lakh: number | null;
        experience_req_years: number | null;
        mse_exemption: boolean | null;
        startup_exemption: boolean | null;
        mse_preference: boolean | null;
        link: string | null;
        summary_hi: string | null;
        summary_en: string | null;
        documents: string[] | null;
        keywords_hit: string[] | null;
        extraction_meta: Record<string, unknown> | null;
      }>(
        `select id, source, external_id, title, ministry, department, organisation, location,
                quantity, end_date, est_value, emd, turnover_req_lakh, experience_req_years,
                mse_exemption, startup_exemption, mse_preference, link, summary_hi, summary_en,
                documents, keywords_hit, extraction_meta
         from public.tenders
         where end_date is null or end_date > now()
         order by created_at desc limit 100`,
      );

      const items = tendersRes.rows
        .map((t) => {
          const ev = evaluateTenderEligibility(profile, {
            id: t.id,
            source: t.source,
            title: t.title,
            department: t.department,
            organisation: t.organisation,
            ministry: t.ministry,
            location: t.location,
            estValueRs: t.est_value,
            emdRs: t.emd,
            turnoverReqLakh: t.turnover_req_lakh,
            experienceReqYears: t.experience_req_years,
            mseExemption: t.mse_exemption,
            startupExemption: t.startup_exemption,
            msePreference: t.mse_preference,
            keywordsHit: t.keywords_hit ?? [],
          });
          if (!ev || ev.verdict === 'not_eligible') return null;
          return {
            id: `live-${t.external_id}`,
            business_id: profile.id,
            verdict: ev.verdict,
            score: ev.score,
            reason_hi: ev.reasonHi,
            reason_en: ev.reasonEn,
            status: 'new',
            feedback: 0,
            created_at: new Date().toISOString(),
            tenders: t,
          };
        })
        .filter(Boolean)
        .sort((a: any, b: any) => (b.score ?? 0) - (a.score ?? 0))
        .slice(0, 50);

      return reply.send({ items });
    });
  }

  // Source Health Monitoring & Controls (Admin)
  app.get('/api/tenders/sources', { preHandler: requireAdmin }, async (_req, reply) => {
    const res = await db.query(`select * from public.tender_sources_health order by source_code`);
    return reply.send({ items: res.rows });
  });

  app.patch('/api/tenders/sources/:code/toggle', { preHandler: requireAdmin }, async (req, reply) => {
    const code = (req.params as { code: string }).code.toUpperCase();
    const parsed = toggleSourceSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid toggle payload' });

    const res = await db.query(
      `update public.tender_sources_health set enabled = $2, updated_at = now() where source_code = $1 returning *`,
      [code, parsed.data.enabled],
    );
    if (!res.rows[0]) return reply.code(404).send({ error: 'Source not found' });
    return reply.send({ source: res.rows[0] });
  });

  app.post('/api/tenders/sources/:code/fetch', { preHandler: requireAdmin }, async (req, reply) => {
    const code = (req.params as { code: string }).code.toUpperCase();
    if (code !== 'GEM') {
      return reply.code(400).send({ error: `Manual fetch not enabled for source ${code}` });
    }
    // Once-a-day rule applies here too; ?force=1 lets an admin fetch again on purpose.
    const force = (req.query as { force?: string }).force === '1';
    try {
      const result = await runDailyGemFetch(db, { force, enrich: false, instanceId: `admin-${process.pid}` });
      // reading the new tenders' PDFs can take minutes: do it after answering
      if (result.ran) void runEnrichment(db, `admin-${process.pid}`);
      const stats = (result.stats ?? {}) as { api?: { fetched?: number } | null; scraper?: { scraped?: number } };
      const fetched = Number(stats.api?.fetched ?? stats.scraper?.scraped ?? 0);
      if (result.ran) {
        await db.query(
          `update public.tender_sources_health
           set last_status = 'ok', last_fetch_at = now(), last_success_at = now(),
               last_error = null, tenders_fetched_last = $2, updated_at = now()
           where source_code = 'GEM'`,
          [fetched],
        ).catch(() => null);
      }
      return reply.send({ ok: true, source: 'GEM', ...result });
    } catch (err) {
      await db.query(
        `update public.tender_sources_health
         set last_status = 'error', last_fetch_at = now(), last_error = $2, updated_at = now()
         where source_code = 'GEM'`,
        [(err as Error).message],
      ).catch(() => null);
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  app.get(
    '/api/tenders/:id/pdf',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const paramCheck = tenderIdParamSchema.safeParse(req.params);
      const queryCheck = pdfQuerySchema.safeParse(req.query);
      if (!paramCheck.success || !queryCheck.success) {
        return reply.code(400).send({ error: 'Invalid tender id or query parameters' });
      }
      const { id } = paramCheck.data;
      const q = queryCheck.data;

      const hasSignedToken = verifySignedPdfToken(id, q.uid, q.exp, q.sig);
      if (!hasSignedToken) {
        await requireAuth(req, reply);
        if (reply.sent) return;
      }

      try {
        if (req.authUser) {
          await assertUserAuthorizedForTenders(db, req.authUser);
        }
        const tender = await findTenderByIdOrExternal(db, id);
        const resolved = await resolveAuthoritativeBidIds(tender, id, pdfDeps);

        if (q.parent_id && resolved.parentBidId && q.parent_id !== resolved.parentBidId) {
          return reply.code(400).send({ error: 'parent_id does not match authoritative parent bid for this tender' });
        }
        if (q.parent_id && !resolved.parentBidId) {
          return reply.code(400).send({ error: 'Unverified parent_id rejected for this tender' });
        }
        if (!resolved.primaryBidId && !resolved.parentBidId) {
          return reply.code(404).send({ error: 'No GeM bid document ID found for this tender' });
        }

        const primaryId = resolved.primaryBidId || resolved.parentBidId!;
        const fetcher = pdfDeps.fetchPdf ?? defaultFetchPdfWithFallback;
        const pdf = await fetcher(primaryId, resolved.parentBidId);
        const fromParent = Boolean(
          pdf.fromParentBid || (resolved.parentBidId && pdf.usedBidId === resolved.parentBidId),
        );
        const safeName = (tender?.external_id || id).replace(/[^A-Za-z0-9._-]+/g, '_');

        return reply
          .header('Content-Type', 'application/pdf')
          .header(
            'Content-Disposition',
            `${q.download === '1' ? 'attachment' : 'inline'}; filename="tender-${safeName}.pdf"`,
          )
          .header('X-From-Parent-Bid', String(fromParent))
          .header('X-Source-Pdf-Url', pdf.sourcePdfUrl)
          .send(pdf.buffer);
      } catch (err) {
        if (err instanceof PdfHttpError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        return reply.code(502).send({ error: (err as Error).message || 'Failed to retrieve PDF' });
      }
    },
  );

  app.get(
    '/api/tenders/:id/details',
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const paramCheck = tenderIdParamSchema.safeParse(req.params);
      const queryCheck = detailsQuerySchema.safeParse(req.query);
      if (!paramCheck.success || !queryCheck.success) {
        return reply.code(400).send({ error: 'Invalid tender id or query parameters' });
      }
      const { id } = paramCheck.data;
      const q = queryCheck.data;

      try {
        await assertUserAuthorizedForTenders(db, req.authUser!);
        const tender = await findTenderByIdOrExternal(db, id);
        if (q.parent_id) {
          const resolved = await resolveAuthoritativeBidIds(tender, id, pdfDeps);
          if (!resolved.parentBidId || q.parent_id !== resolved.parentBidId) {
            return reply.code(400).send({ error: 'Unverified or mismatched parent_id rejected' });
          }
        }

        const requireGemini = q.require_gemini === '1' || q.require_gemini === 'true';
        const force = q.force === '1' || q.force === 'true';
        const details = await getOrParseTenderDetails(
          db,
          id,
          { requireGemini, force, userId: req.authUser!.id },
          pdfDeps,
        );
        return reply.send(details);
      } catch (err) {
        if (err instanceof PdfHttpError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        return reply.code(502).send({ error: (err as Error).message || 'Failed to extract tender details' });
      }
    },
  );
}
