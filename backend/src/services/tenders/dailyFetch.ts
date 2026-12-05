import { env, isRemoteGemFetchDisabled } from '../../config/env.js';
import type { DbClient } from '../../db/pool.js';
import { runWithJobLock } from '../../scheduler/cron.js';
import { enrichPendingTenders } from './enrichment.js';
import { fetchAndStoreGemTenders } from './gem.js';
import type { PdfServiceDeps } from './pdfService.js';
import { syncFromScraperService } from './scraperBridge.js';

export const DAILY_JOB = 'gem-daily-fetch';
const MAX_FAILED_ATTEMPTS_PER_DAY = 3;
const RETRY_AFTER_FAILURE_MS = 2 * 60 * 60 * 1000;

/** Removes expired/closed tenders from public.tenders (cascades stale matches/docs; preserves service_requests via ON DELETE SET NULL). */
export async function purgeClosedTenders(db: DbClient): Promise<number> {
  const res = await db.query<{ id: string }>(
    `delete from public.tenders
     where end_date is not null and end_date < now()
     returning id`,
  );
  return res.rowCount ?? res.rows.length;
}

export interface DailyStatus {
  okToday: boolean;
  failedToday: number;
  lastRunAt: Date | null;
}

/** What today's (India date) GeM listing fetch has done so far. */
export async function gemFetchStatusToday(db: DbClient): Promise<DailyStatus> {
  const res = await db.query<{ ok: boolean | null; finished_at: string | Date }>(
    `select coalesce((stats->>'ok')::boolean, status = 'completed') as ok, finished_at
     from public.run_logs
     where job = $1
       and finished_at >= (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')
     order by finished_at desc`,
    [DAILY_JOB],
  );
  const rows = res.rows;
  return {
    okToday: rows.some((r) => r.ok === true),
    failedToday: rows.filter((r) => r.ok !== true).length,
    lastRunAt: rows[0] ? new Date(rows[0].finished_at) : null,
  };
}

export function canFetchNow(s: DailyStatus, now = Date.now()): { allowed: boolean; reason: string } {
  if (s.okToday) return { allowed: false, reason: 'already_fetched_today' };
  if (s.failedToday >= MAX_FAILED_ATTEMPTS_PER_DAY) return { allowed: false, reason: 'too_many_failures_today' };
  if (s.failedToday > 0 && s.lastRunAt && now - s.lastRunAt.getTime() < RETRY_AFTER_FAILURE_MS) {
    return { allowed: false, reason: 'retry_later' };
  }
  return { allowed: true, reason: 'due' };
}

/** True once India time has passed GEM_DAILY_FETCH_TIME today (used by the hourly catch-up). */
export function isPastDailyTime(now = new Date(), time = env.GEM_DAILY_FETCH_TIME): boolean {
  const [h, m] = time.split(':').map(Number);
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return minutes >= h * 60 + m;
}

export interface DailyFetchResult {
  ran: boolean;
  reason: string;
  stats?: Record<string, unknown>;
  enrichment?: Record<string, unknown> | null;
}

/**
 * Fetches GeM tender listings at most once per India day (a failed attempt may be retried
 * after 2 hours, up to 3 times). Every caller - the cron job, "match now", the admin button -
 * goes through here, so GeM is not asked again the same day. Pass force=true to override (admin).
 */
export async function runDailyGemFetch(
  db: DbClient,
  opts: { force?: boolean; instanceId?: string; enrich?: boolean; enrichDeps?: PdfServiceDeps } = {},
): Promise<DailyFetchResult> {
  if (!opts.force && isRemoteGemFetchDisabled()) {
    await purgeClosedTenders(db).catch(() => 0);
    return { ran: false, reason: 'remote_gem_fetch_disabled' };
  }
  if (!opts.force) {
    const gate = canFetchNow(await gemFetchStatusToday(db));
    if (!gate.allowed) return { ran: false, reason: gate.reason };
  }

  const lock = await runWithJobLock(db, DAILY_JOB, 1800, opts.instanceId ?? `backend-${process.pid}`, async () => {
    const purgedClosed = await purgeClosedTenders(db).catch(() => 0);
    const kwRes = await db.query<{ kw: string }>(
      `select distinct unnest(keywords) as kw from public.businesses where active = true limit 50`,
    );
    const kws = kwRes.rows.map((r) => r.kw).filter(Boolean);
    if (!kws.length) return { ok: true, purgedClosed, keywords: 0, note: 'no business keywords yet' };

    // 1. scraper service (if running); 2. GeM listing API as fallback
    const scraper = await syncFromScraperService(db, kws, { maxKeywords: 50 }).catch((e: Error) => ({
      scraped: 0, stored: 0, error: e.message,
    }));
    let api: { fetched: number; inserted: number } | null = null;
    if (!scraper.stored) {
      api = await fetchAndStoreGemTenders(db, kws, 50);
    }
    return { ok: true, purgedClosed, keywords: kws.length, scraper, api };
  });

  if (!lock.acquired) return { ran: false, reason: 'running_elsewhere' };

  let enrichment: Record<string, unknown> | null = null;
  if (opts.enrich !== false) {
    enrichment = await runEnrichment(db, opts.instanceId, opts.enrichDeps);
  }
  return { ran: true, reason: opts.force ? 'forced' : 'due', stats: lock.stats, enrichment };
}

/** Reads the bid documents of new open tenders (each PDF downloaded once, then cached). */
export async function runEnrichment(db: DbClient, instanceId?: string, deps?: PdfServiceDeps) {
  const e = await runWithJobLock(db, 'enrich-tenders', 3600, instanceId ?? `backend-${process.pid}`, async () =>
    enrichPendingTenders(db, { deps }),
  ).catch(() => null);
  return e?.stats ?? null;
}
