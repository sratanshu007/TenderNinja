import { env, isRemoteGemFetchDisabled } from '../../config/env.js';
import type { DbClient } from '../../db/pool.js';
import { runWithJobLock } from '../../scheduler/cron.js';
import { enrichPendingTenders } from './enrichment.js';
import { fetchAndStoreGemTenders } from './gem.js';
import type { PdfServiceDeps } from './pdfService.js';
import { syncFromScraperService } from './scraperBridge.js';

export const DAILY_JOB = 'gem-daily-fetch';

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

/**
 * GeM is scraped ONE time per India day, inside the fetch window only (default 06:00-06:30).
 * A failed or blocked attempt is not retried the same day: hammering GeM again is what gets the IP blocked.
 */
export function canFetchNow(s: DailyStatus, now = Date.now()): { allowed: boolean; reason: string } {
  if (s.okToday) return { allowed: false, reason: 'already_fetched_today' };
  if (s.failedToday > 0) return { allowed: false, reason: 'already_attempted_today' };
  if (!isWithinFetchWindow(new Date(now))) return { allowed: false, reason: 'outside_fetch_window' };
  return { allowed: true, reason: 'due' };
}

/**
 * Gate for a run started by hand on this computer (npm run sync:india). The time window does not apply - the
 * operator picks the moment - but the rest does: one scrape a day, and a failed/blocked one is not repeated the
 * same day unless the operator says so with --force.
 */
export function canRunManualScrape(s: DailyStatus, force: boolean): { allowed: boolean; reason: string } {
  if (force) return { allowed: true, reason: 'forced' };
  if (s.okToday) return { allowed: false, reason: 'already_fetched_today' };
  if (s.failedToday > 0) return { allowed: false, reason: 'already_attempted_today' };
  return { allowed: true, reason: 'due' };
}

/** True from GEM_DAILY_FETCH_TIME until GEM_FETCH_WINDOW_MINUTES later, India time. */
export function isWithinFetchWindow(
  now = new Date(),
  time = env.GEM_DAILY_FETCH_TIME,
  windowMinutes = env.GEM_FETCH_WINDOW_MINUTES,
): boolean {
  const [h, m] = time.split(':').map(Number);
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const start = h * 60 + m;
  return minutes >= start && minutes < start + windowMinutes;
}

export interface DailyFetchResult {
  ran: boolean;
  reason: string;
  stats?: Record<string, unknown>;
  enrichment?: Record<string, unknown> | null;
}

/**
 * Fetches GeM tender listings once per India day, only inside the fetch window, never retried the
 * same day. Every caller - the cron job, "match now", the admin button -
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

  const lock = await runWithJobLock(db, DAILY_JOB, (env.GEM_FETCH_WINDOW_MINUTES + 5) * 60, opts.instanceId ?? `backend-${process.pid}`, async () => {
    const purgedClosed = await purgeClosedTenders(db).catch(() => 0);
    const kwRes = await db.query<{ kw: string }>(
      `select distinct unnest(keywords) as kw from public.businesses where active = true limit 50`,
    );
    const kws = kwRes.rows.map((r) => r.kw).filter(Boolean);
    if (!kws.length) return { ok: true, purgedClosed, keywords: 0, note: 'no business keywords yet' };

    // 1. scraper service (if running); 2. GeM listing API as fallback
    const scraper = await syncFromScraperService(db, kws, {
      maxKeywords: 50,
      waitMs: env.GEM_FETCH_WINDOW_MINUTES * 60_000,
      maxMinutes: env.GEM_FETCH_WINDOW_MINUTES,
    }).catch((e: Error) => ({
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
