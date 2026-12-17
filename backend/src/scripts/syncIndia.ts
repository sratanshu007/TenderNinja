import 'dotenv/config';
import { env } from '../config/env.js';
import { getPool } from '../db/pool.js';
import { runWithJobLock } from '../scheduler/cron.js';
import { DAILY_JOB, canRunManualScrape, gemFetchStatusToday, purgeClosedTenders } from '../services/tenders/dailyFetch.js';
import { loadCandidates } from '../services/tenders/candidateFilter.js';
import { evaluateTenderEligibility } from '../services/tenders/eligibilityEngine.js';
import { enrichAllPending } from '../services/tenders/enrichment.js';
import { normalizeBusinessProfile } from '../services/tenders/profileExtractor.js';
import { syncFromScraperService } from '../services/tenders/scraperBridge.js';

function numFlag(name: string, fallback: number): number {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
  const val = arg ? Number(arg.split('=')[1]) : NaN;
  return Number.isFinite(val) && val > 0 ? Math.floor(val) : fallback;
}

const hasFlag = (name: string) => process.argv.includes(`--${name}`);

process.on('exit', (code) => console.log(`[sync:india] process exiting, code=${code}`));
process.on('unhandledRejection', (err) => {
  console.error('[sync:india] unhandled error:', err);
  process.exit(1);
});

async function main() {
  // Single-session Python downloader on Indian IP (avoids redundant un-cookied Node fetch hit per PDF)
  process.env.PREFER_BID_READER_DOWNLOAD = '1';
  // Always allow local Indian-IP GeM fetches even if DISABLE_REMOTE_GEM_FETCH=true is set in .env
  env.DISABLE_REMOTE_GEM_FETCH = 'false';

  const enrichOnly = hasFlag('enrich-only');
  const forceScrape = hasFlag('force');
  const visible = hasFlag('visible');
  const retryRenderFailed = hasFlag('retry-render-failed');
  const matchOnly = hasFlag('match-only'); // matching only (database only): no PDF is downloaded
  const maxMinutes = numFlag('max-minutes', 0); // 0 = no time box
  const deadline = maxMinutes > 0 ? Date.now() + maxMinutes * 60_000 : undefined;
  const limit = Math.min(numFlag('limit', 25), 60);
  const maxPages = Math.min(numFlag('pages', 3), 5);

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
      const gate = canRunManualScrape(status, forceScrape);
      if (!gate.allowed) {
        console.log(
          gate.reason === 'already_attempted_today'
            ? '[sync:india] GeM was already tried today and failed/was blocked — NOT trying again (that is how the IP gets blocked). Pass --force only if you really want to.'
            : '[sync:india] GeM listings already fetched today — skipping scrape (pass --force to re-scrape).',
        );
      } else {
        const lock = await runWithJobLock(db, DAILY_JOB, 1800, `india-sync-${process.pid}`, async () => {
          const scraper = await syncFromScraperService(db, allKeywords, {
            preferCli: true,
            maxKeywords: numFlag('keywords', 50),
            maxPages,
            headless: !visible, // --visible = watch Chrome work (good for the first check)
            // maxMinutes defaults to GEM_FETCH_WINDOW_MINUTES (30): the scraper stops itself at that point
          });
          console.log(`[sync:india] scraper finished: scraped=${scraper.scraped}, stored=${scraper.stored}`);
          return { ok: scraper.scraped > 0 || scraper.stored > 0, source: 'india-sync', scraper, keywords: allKeywords.length };
        });
        if (!lock.acquired) {
          console.log('[sync:india] another daily fetch lock is active; continuing to matching & enrichment.');
        }
      }
    }

    // 3. Re-score open tenders for each active business. Instead of "the newest 300", each business gets the open
    //    tenders whose text matches ITS keywords (same word rules as the eligibility engine), so a big listing
    //    backfill is searched completely. --match-cap=N limits candidates per business (default 5000).
    const matchCap = Math.min(numFlag('match-cap', 5000), 20000);
    let totalMatched = 0;
    console.log(`[sync:india] matching ${profiles.length} businesses (this can take a few minutes) ...`);
    let bizNo = 0;
    for (const profile of profiles) {
      bizNo++;
      const candidates = await loadCandidates(db, profile, matchCap);
      console.log(`[sync:india] business ${bizNo}/${profiles.length}: ${candidates.length} candidate tenders`);
      if (candidates.length >= matchCap) {
        console.log(`[sync:india] business ${profile.id}: candidate cap ${matchCap} reached - raise --match-cap to look at more tenders`);
      }
      const rows: Array<[string, string, string, number, string, string]> = [];
      for (const t of candidates) {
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
          documentRead: t.extraction_status === 'parsed',
        });
        if (!ev || ev.verdict === 'not_eligible') continue;
        rows.push([profile.id, t.id, ev.verdict, ev.score, ev.reasonHi, ev.reasonEn]);
      }
      // One round trip per 400 rows instead of one per tender (the database is far away, so this is ~100x faster).
      for (let i = 0; i < rows.length; i += 400) {
        const chunk = rows.slice(i, i + 400);
        const placeholders = chunk
          .map((_, r) => `($${r * 6 + 1}, $${r * 6 + 2}, $${r * 6 + 3}, $${r * 6 + 4}, $${r * 6 + 5}, $${r * 6 + 6})`)
          .join(', ');
        await db.query(
          `insert into public.matches (business_id, tender_id, verdict, score, reason_hi, reason_en)
           values ${placeholders}
           on conflict (business_id, tender_id) do update
             set verdict = excluded.verdict,
                 score = excluded.score,
                 reason_hi = excluded.reason_hi,
                 reason_en = excluded.reason_en`,
          chunk.flat(),
        );
      }
      const bizMatched = rows.length;
      console.log(`[sync:india] business ${bizNo}/${profiles.length}: matched ${bizMatched}`);
      if (bizMatched > 0) {
        await db.query(`update public.businesses set last_matched_at = now() where id = $1`, [profile.id]);
      }
      totalMatched += bizMatched;
    }
    console.log(`[sync:india] matched open evaluations upserted=${totalMatched}`);

    if (matchOnly) {
      console.log('[sync:india] --match-only: matching done, no PDFs downloaded.');
      return;
    }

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

    // 4. Read the bid documents of ALL pending matched open tenders, best match first, in batches of `limit`
    //    (4.5-7s gap between PDFs, stops after 2 failures in a row). --max-total caps one run (default 100, max 300).
    const enriched = await enrichAllPending(db, {
      onlyMatched: true,
      limit,
      maxTotal: Math.min(numFlag('max-total', 100), 300),
      deadline,
      // gap between PDFs: default 4.5-7 s; --delay-ms=1500 --jitter-ms=500 makes it faster (never below 1 s)
      delayMs: Math.max(1000, numFlag('delay-ms', 4500)),
      jitterMs: numFlag('jitter-ms', 2500),
      maxConsecutiveErrors: 2,
    });
    console.log('[sync:india] matched PDF enrichment result:', enriched);
    if (enriched.capReached) {
      console.log('[sync:india] more bids are still pending - run again (or raise --max-total) to read the rest.');
    }
    if (enriched.stoppedEarly) {
      console.log('[sync:india] stopped early: GeM kept failing. Wait a while before running again.');
      process.exitCode = 2; // lets the automation start its cooldown
    }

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
