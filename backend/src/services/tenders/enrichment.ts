import { env } from '../../config/env.js';
import type { DbClient } from '../../db/pool.js';
import { getOrParseTenderDetails, type PdfServiceDeps } from './pdfService.js';

const MAX_ATTEMPTS = 3;

/**
 * Reads the bid documents of open GeM tenders that have not been read yet, so matching
 * (turnover / experience / MSE / EMD) has the conditions before anyone opens the tender.
 */
export async function enrichPendingTenders(
  db: DbClient,
  opts: {
    limit?: number;
    delayMs?: number;
    jitterMs?: number;
    onlyMatched?: boolean;
    maxConsecutiveErrors?: number;
    deps?: PdfServiceDeps;
  } = {},
): Promise<{ picked: number; parsed: number; failed: number; stoppedEarly?: boolean }> {
  const limit = Math.max(1, Math.min(opts.limit ?? env.ENRICH_BATCH, 100));
  const delayMs = opts.delayMs ?? 3000;
  const jitterMs = Math.max(0, opts.jitterMs ?? 0);
  const maxConsecutive = Math.max(1, opts.maxConsecutiveErrors ?? 100);
  const matchedClause = opts.onlyMatched
    ? `and exists (select 1 from public.matches m where m.tender_id = public.tenders.id and m.status <> 'skipped')`
    : '';
  const rows = await db.query<{ id: string }>(
    `select id from public.tenders
     where source = 'GEM'
       and coalesce(extraction_status, 'pending') in ('pending', 'failed')
       and enrich_attempts < $2
       and (end_date is null or end_date > now())
       and (link like '%showbidDocument/%' or external_id like 'GEM/%')
       ${matchedClause}
     order by end_date asc nulls last, created_at desc
     limit $1`,
    [limit, MAX_ATTEMPTS],
  );

  let parsed = 0;
  let failed = 0;
  let consecutive = 0;
  let stoppedEarly = false;
  for (const [i, row] of rows.rows.entries()) {
    try {
      await getOrParseTenderDetails(db, row.id, { userId: 'system-enrichment' }, opts.deps ?? {});
      parsed++;
      consecutive = 0;
    } catch (err) {
      failed++;
      consecutive++;
      await db
        .query(
          `update public.tenders
           set enrich_attempts = enrich_attempts + 1,
               extraction_status = 'failed',
               extraction_meta = coalesce(extraction_meta, '{}'::jsonb) || jsonb_build_object('last_error', $2::text, 'last_error_at', now())
           where id = $1`,
          [row.id, String((err as Error).message || err).slice(0, 500)],
        )
        .catch(() => null);
      if (consecutive >= maxConsecutive) {
        stoppedEarly = true;
        break;
      }
    }
    if (i < rows.rows.length - 1 && (delayMs > 0 || jitterMs > 0)) {
      const wait = delayMs + (jitterMs > 0 ? Math.floor(Math.random() * jitterMs) : 0);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  return { picked: rows.rows.length, parsed, failed, ...(stoppedEarly ? { stoppedEarly: true } : {}) };
}
