import { env } from '../../config/env.js';
import type { DbClient } from '../../db/pool.js';
import { getOrParseTenderDetails, type PdfServiceDeps } from './pdfService.js';

const MAX_ATTEMPTS = 3;

/** One of N equal parts of the work: part `index` (1-based) of `count`. */
export interface Shard {
  index: number;
  count: number;
}

/** Reads "2/4" -> {index: 2, count: 4}. Returns null for anything that is not a valid part. */
export function parseShard(text: string | undefined | null): Shard | null {
  const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(text ?? '');
  if (!m) return null;
  const index = Number(m[1]);
  const count = Number(m[2]);
  if (!Number.isInteger(index) || !Number.isInteger(count) || count < 2 || count > 20 || index < 1 || index > count) return null;
  return { index, count };
}

/**
 * SQL condition that keeps only this shard's tenders. Every bid belongs to exactly one shard (decided by its
 * GeM bid number), so several people can each read a different part without ever downloading the same PDF twice.
 * Both numbers are validated integers, so they are safe to put into the text.
 */
export function shardClause(shard: Shard | null | undefined): string {
  if (!shard) return '';
  const count = Math.floor(shard.count);
  const index = Math.floor(shard.index);
  return `and (abs(hashtext(coalesce(external_id, id::text))::bigint) % ${count}) = ${index - 1}`;
}

/** One bid whose PDF could not be read, kept so the operator can see which bids fail and why. */
export interface PdfFailure {
  id: string;
  bid: string | null;
  error: string;
  /** True when the problem is this one bid (it has no document, the file is empty/invalid ...), not GeM refusing us. */
  bidSpecific: boolean;
}

/**
 * A failure that belongs to one bid, not to GeM: the bid has no document, the PDF is empty or not a PDF, the
 * tender is not synced. These must not count towards "GeM keeps failing", otherwise a few bad bids in a row
 * switch the whole queue off for hours. Blocks and network trouble (HTTP 403/408/429/5xx, timeouts, "fetch
 * failed", a bid_reader that does not start) are NOT bid-specific and still stop the queue.
 */
export function isBidSpecificFailure(err: unknown): boolean {
  const status = (err as { statusCode?: unknown })?.statusCode;
  if (typeof status === 'number' && status >= 400 && status < 500 && ![403, 408, 429].includes(status)) return true;
  const msg = String((err as Error)?.message ?? err);
  return /no gem bid document|no bid document|no document|empty pdf|0 bytes|invalid pdf|not synced/i.test(msg);
}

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
    /** For the all-bids queue: matched first, then bids open 3+ days (soonest closing first), then the rest. */
    prioritize?: boolean;
    maxConsecutiveErrors?: number;
    /** Tender ids already tried in this run (filled in here), so a multi-batch run never picks the same bid twice. */
    skipIds?: Set<string>;
    /** Epoch ms: stop before starting the next PDF once this time has passed (a time-boxed session). */
    deadline?: number;
    /** Only this part of the bids (e.g. part 2 of 4), so several people can work side by side. */
    shard?: Shard | null;
    deps?: PdfServiceDeps;
  } = {},
): Promise<{ picked: number; parsed: number; failed: number; failures: PdfFailure[]; stoppedEarly?: boolean; timeUp?: boolean }> {
  const limit = Math.max(1, Math.min(opts.limit ?? env.ENRICH_BATCH, 100));
  const delayMs = opts.delayMs ?? 3000;
  const jitterMs = Math.max(0, opts.jitterMs ?? 0);
  const maxConsecutive = Math.max(1, opts.maxConsecutiveErrors ?? 100);
  const matchedClause = opts.onlyMatched
    ? `and exists (select 1 from public.matches m where m.tender_id = public.tenders.id and m.status <> 'skipped')`
    : '';
  const matchScore = `(select max(m.score) from public.matches m where m.tender_id = public.tenders.id and m.status <> 'skipped')`;
  // Matched tenders: best match score first (the bids that matter get read first), then soonest closing.
  // prioritize (all-bids queue): matched first, then bids that stay open 3+ days, then the rest.
  const orderBy = opts.onlyMatched
    ? `${matchScore} desc nulls last,
       end_date asc nulls last, created_at desc`
    : opts.prioritize
      ? `${matchScore} desc nulls last,
       (case when end_date is null or end_date >= now() + interval '3 days' then 0 else 1 end),
       end_date asc nulls last, created_at desc`
      : `end_date asc nulls last, created_at desc`;
  const rows = await db.query<{ id: string }>(
    `select id from public.tenders
     where source = 'GEM'
       and coalesce(extraction_status, 'pending') in ('pending', 'failed')
       and enrich_attempts < $2
       and (end_date is null or end_date > now())
       and (link like '%showbidDocument/%' or external_id like 'GEM/%')
       and id::text <> all($3::text[])
       ${shardClause(opts.shard)}
       ${matchedClause}
     order by ${orderBy}
     limit $1`,
    [limit, MAX_ATTEMPTS, opts.skipIds ? [...opts.skipIds] : []],
  );
  for (const r of rows.rows) opts.skipIds?.add(r.id);

  let parsed = 0;
  let failed = 0;
  let consecutive = 0;
  const failures: PdfFailure[] = [];
  let stoppedEarly = false;
  let timeUp = false;
  for (const [i, row] of rows.rows.entries()) {
    if (opts.deadline && Date.now() >= opts.deadline) {
      timeUp = true;
      break;
    }
    try {
      await getOrParseTenderDetails(db, row.id, { userId: 'system-enrichment' }, opts.deps ?? {});
      parsed++;
      consecutive = 0;
    } catch (err) {
      failed++;
      const bidSpecific = isBidSpecificFailure(err);
      // A bid with no document says nothing about GeM; only the other failures count towards stopping the queue.
      if (!bidSpecific) consecutive++;
      const message = String((err as Error).message || err).slice(0, 500);
      const bidRow = await db
        .query<{ external_id: string | null }>(`select external_id from public.tenders where id = $1`, [row.id])
        .catch(() => null);
      failures.push({ id: row.id, bid: bidRow?.rows[0]?.external_id ?? null, error: message, bidSpecific });
      await db
        .query(
          `update public.tenders
           set enrich_attempts = enrich_attempts + 1,
               extraction_status = 'failed',
               extraction_meta = coalesce(extraction_meta, '{}'::jsonb) || jsonb_build_object('last_error', $2::text, 'last_error_at', now())
           where id = $1`,
          [row.id, message],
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
  return { picked: rows.rows.length, parsed, failed, failures, ...(stoppedEarly ? { stoppedEarly: true } : {}), ...(timeUp ? { timeUp: true } : {}) };
}

export interface EnrichAllResult {
  picked: number;
  parsed: number;
  failed: number;
  batches: number;
  /** Every bid that failed in this run (with the error), so the caller can log them. */
  failures: PdfFailure[];
  /** True when the run stopped because GeM kept failing (not because the list ran out). */
  stoppedEarly: boolean;
  /** True when the maxTotal cap was reached, so more bids are probably still pending: run it again later. */
  capReached: boolean;
  /** True when the time box (deadline) ran out. */
  timeUp: boolean;
}

/**
 * Reads pending bid documents in batches until none are left, the maxTotal cap is reached, or GeM starts
 * failing. Same slow pace as before (delay + jitter between every PDF), so it never hammers GeM.
 */
export async function enrichAllPending(
  db: DbClient,
  opts: Omit<NonNullable<Parameters<typeof enrichPendingTenders>[1]>, 'skipIds'> & { maxTotal?: number } = {},
): Promise<EnrichAllResult> {
  const { maxTotal: rawMax, ...rest } = opts;
  const maxTotal = Math.max(1, Math.min(rawMax ?? 100, 500));
  const batchSize = Math.max(1, Math.min(rest.limit ?? env.ENRICH_BATCH, 100));
  const skipIds = new Set<string>();
  const out: EnrichAllResult = { picked: 0, parsed: 0, failed: 0, failures: [], batches: 0, stoppedEarly: false, capReached: false, timeUp: false };

  while (out.picked < maxTotal) {
    if (rest.deadline && Date.now() >= rest.deadline) {
      out.timeUp = true;
      return out;
    }
    const r = await enrichPendingTenders(db, { ...rest, limit: Math.min(batchSize, maxTotal - out.picked), skipIds });
    if (r.picked === 0) return out; // nothing left
    out.batches++;
    out.picked += r.picked;
    out.parsed += r.parsed;
    out.failed += r.failed;
    out.failures.push(...r.failures);
    if (r.stoppedEarly) {
      out.stoppedEarly = true;
      return out;
    }
    if (r.timeUp) {
      out.timeUp = true;
      return out;
    }
    const gap = (rest.delayMs ?? 3000) + (rest.jitterMs ? Math.floor(Math.random() * rest.jitterMs) : 0);
    if (gap > 0) await new Promise((res) => setTimeout(res, gap));
  }
  out.capReached = true;
  return out;
}
