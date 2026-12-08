import 'dotenv/config';
import { env } from '../config/env.js';
import { getPool } from '../db/pool.js';
import { runWithJobLock } from '../scheduler/cron.js';
import { DAILY_JOB, gemFetchStatusToday, purgeClosedTenders } from '../services/tenders/dailyFetch.js';
import { evaluateTenderEligibility } from '../services/tenders/eligibilityEngine.js';
import { enrichPendingTenders } from '../services/tenders/enrichment.js';
import { normalizeBusinessProfile } from '../services/tenders/profileExtractor.js';
import { syncFromScraperService } from '../services/tenders/scraperBridge.js';

function numFlag(name: string, fallback: number): number {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
  const val = arg ? Number(arg.split('=')[1]) : NaN;
  return Number.isFinite(val) && val > 0 ? Math.floor(val) : fallback;
}

const hasFlag = (name: string) => process.argv.includes(`--${name}`);

async function main() {
  // Single-session Python downloader on Indian IP (avoids redundant un-cookied Node fetch hit per PDF)
  process.env.PREFER_BID_READER_DOWNLOAD = '1';
  // Always allow local Indian-IP GeM fetches even if DISABLE_REMOTE_GEM_FETCH=true is set in .env
  env.DISABLE_REMOTE_GEM_FETCH = 'false';

  const enrichOnly = hasFlag('enrich-only');
  const forceScrape = hasFlag('force');
  const retryRenderFailed = hasFlag('retry-render-failed');
  const limit = Math.min(numFlag('limit', 25), 60);
  const maxPages = Math.min(numFlag('pages', 1), 5);

  const db = getPool();
  try {
    console.log(`[sync:india] starting (enrichOnly=${enrichOnly}, maxPages=${maxPages}, enrichLimit=${limit})`);

    // 1. Always purge closed/expired tenders first so DB only holds open tenders
    const purged = await purgeClosedTenders(db);
    console.log(`[sync:india] removed closed tenders=${purged}`);

    const bizRes = await db.query<Record<string, unknown>>(
      `select * from public.businesses where active = true`,
    );
    const profiles = bizRes.rows.map((r) => normalizeBusinessProfile(r));
    const allKeywords = Array.from(
      new Set(
        profiles
          .filter((p) => p.offerings.sources.includes('GEM'))
          .flatMap((p) => p.offerings.keywords)
          .map((k) => k.trim())
          .filter(Boolean),
      ),
    );
    console.log(`[sync:india] active businesses=${profiles.length}, unique GeM keywords=${allKeywords.length}`);

    // 2. Fetch fresh open GeM tenders (once per day unless --force)
    if (!enrichOnly && allKeywords.length > 0) {
      const status = await gemFetchStatusToday(db);
      if (status.okToday && !forceScrape) {
        console.log('[sync:india] GeM listings already fetched today — skipping scrape (pass --force to re-scrape).');
      } else {
        const lock = await runWithJobLock(db, DAILY_JOB, 1800, `india-sync-${process.pid}`, async () => {
          const scraper = await syncFromScraperService(db, allKeywords, {
            preferCli: true,
            maxKeywords: 15,
            maxPages,
          });
          console.log(`[sync:india] scraper finished: scraped=${scraper.scraped}, stored=${scraper.stored}`);
          return { ok: scraper.scraped > 0 || scraper.stored > 0, source: 'india-sync', scraper, keywords: allKeywords.length };
        });
        if (!lock.acquired) {
          console.log('[sync:india] another daily fetch lock is active; continuing to matching & enrichment.');
        }
      }
    }

    // 3. Re-score ONLY currently open tenders for active businesses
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
       where end_date is null or end_date > now()
       order by created_at desc limit 300`,
    );

    let totalMatched = 0;
    for (const profile of profiles) {
      let bizMatched = 0;
      for (const t of tendersRes.rows) {
        if (!profile.offerings.sources.includes(t.source)) continue;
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
        if (!ev || ev.verdict === 'not_eligible') continue;
        await db.query(
          `insert into public.matches (business_id, tender_id, verdict, score, reason_hi, reason_en)
           values ($1, $2, $3, $4, $5, $6)
           on conflict (business_id, tender_id) do update
             set verdict = excluded.verdict,
                 score = excluded.score,
                 reason_hi = excluded.reason_hi,
                 reason_en = excluded.reason_en`,
          [profile.id, t.id, ev.verdict, ev.score, ev.reasonHi, ev.reasonEn],
        );
        bizMatched++;
      }
      if (bizMatched > 0) {
        await db.query(`update public.businesses set last_matched_at = now() where id = $1`, [profile.id]);
      }
      totalMatched += bizMatched;
    }
    console.log(`[sync:india] matched open evaluations upserted=${totalMatched}`);

    if (retryRenderFailed) {
      const reset = await db.query(
        `update public.tenders
         set extraction_status = 'pending', enrich_attempts = 0
         where extraction_status = 'failed'
           and (
             extraction_meta->>'last_error' like '%timed out%'
             or extraction_meta->>'last_error' like '%GeM did not return a PDF%'
             or extraction_meta->>'last_error' like '%fetch failed%'
           )`,
      );
      console.log(`[sync:india] reset prior Render-blocked failures=${reset.rowCount ?? 0}`);
    }

    // 4. Enrich ONLY new/unparsed matched open tenders (4.5-7s gap)
    const enriched = await enrichPendingTenders(db, {
      onlyMatched: true,
      limit,
      delayMs: 4500,
      jitterMs: 2500,
      maxConsecutiveErrors: 2,
    });
    console.log('[sync:india] matched PDF enrichment result:', enriched);

    // 5. Sweep again in case bids closed while matching/PDF enrichment ran
    const purgedAfter = await purgeClosedTenders(db);
    if (purgedAfter > 0) {
      console.log(`[sync:india] removed newly-expired closed tenders=${purgedAfter}`);
    }
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error('[sync:india] fatal error:', err);
  process.exit(1);
});
