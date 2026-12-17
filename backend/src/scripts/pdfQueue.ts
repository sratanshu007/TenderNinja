import 'dotenv/config';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import { getPool } from '../db/pool.js';
import { enrichAllPending, parseShard, shardClause } from '../services/tenders/enrichment.js';
import { getPdfStore } from '../services/tenders/pdfCache.js';

/**
 * Slowly downloads the bid PDF of EVERY open GeM tender in the database and keeps it (Supabase Storage when
 * configured, otherwise the .pdf-cache folder). A PDF already stored is never downloaded again.
 *
 *   npm run pdf:queue                     one sitting (default 300 PDFs)
 *   npm run pdf:queue -- --max-total=100  a smaller sitting
 *   npm run pdf:queue -- --max-minutes=20 stop after 20 minutes (time-boxed session)
 *   npm run pdf:queue -- --status         only show how many are left
 *   npm run pdf:queue -- --delay-ms=1500 --jitter-ms=500   shorter gap between PDFs (default 4500/2500, min 1000)
 *   npm run pdf:queue -- --shard=2/4      only part 2 of 4 (several people can each take a different part, so no
 *                                         PDF is downloaded twice; every bid belongs to exactly one part)
 *
 * Order: tenders that match a business first (best score first), then bids that stay open 3+ days (soonest
 * closing first), then the rest. Same slow pace as the normal enrichment (4.5-7 s between PDFs). It stops after
 * 4 GeM failures in a row (--max-failures=N changes that) and then refuses to run for 6 hours, so GeM is not
 * hammered. A bid that simply has no document / an empty or invalid PDF does not count as a GeM failure.
 * Every failed bid (id + error) is written to .pdfqueue-state.json under failed_bids.
 * OpenAI is OFF here (it would be one paid call per PDF); pass --llm to switch it on.
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATE_FILE = path.resolve(__dirname, '../../.pdfqueue-state.json');
const COOLDOWN_HOURS = 6;
const MAX_ATTEMPTS = 3; // same limit as enrichment.ts
const DEFAULT_MAX_FAILURES = 4; // GeM failures in a row before the queue stops
const KEEP_FAILED_BIDS = 200;

const hasFlag = (name: string) => process.argv.includes(`--${name}`);
function numFlag(name: string, fallback: number): number {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
  const val = arg ? Number(arg.split('=')[1]) : NaN;
  return Number.isFinite(val) && val > 0 ? Math.floor(val) : fallback;
}

interface QueueState {
  blocked_until: string | null;
  last_error: string | null;
  sittings: Array<Record<string, unknown>>;
  /** The most recent failed bids: which bid, why, and whether it was the bid's own problem or GeM's. */
  failed_bids?: Array<{ at: string; id: string; bid: string | null; error: string; bidSpecific: boolean }>;
}
async function loadState(): Promise<QueueState> {
  try {
    return JSON.parse(await readFile(STATE_FILE, 'utf8')) as QueueState;
  } catch {
    return { blocked_until: null, last_error: null, sittings: [] };
  }
}
const saveState = (s: QueueState) => writeFile(STATE_FILE, JSON.stringify(s, null, 2));

async function main(): Promise<number> {
  const shardArg = process.argv.find((a) => a.startsWith('--shard='));
  const shard = shardArg ? parseShard(shardArg.split('=')[1]) : null;
  if (shardArg && !shard) {
    console.error('[pdf:queue] --shard must look like 2/4 (part 2 of 4; 2 to 20 parts).');
    return 1;
  }
  const db = getPool();
  try {
    const pending = await db.query<{ n: number }>(
      `select count(*)::int as n from public.tenders
       where source = 'GEM'
         and coalesce(extraction_status, 'pending') in ('pending', 'failed')
         and enrich_attempts < $1
         and (end_date is null or end_date > now())
         and (link like '%showbidDocument/%' or external_id like 'GEM/%')
         ${shardClause(shard)}`,
      [MAX_ATTEMPTS],
    );
    const left = pending.rows[0]?.n ?? 0;
    const state = await loadState();
    console.log(`[pdf:queue] open bids still without a stored PDF${shard ? ` (part ${shard.index} of ${shard.count})` : ''}: ${left}`);
    console.log(`[pdf:queue] PDFs are kept in: ${getPdfStore().kind}${getPdfStore().kind === 'disk' ? ' (Supabase is not configured - using the .pdf-cache folder)' : ''}`);
    if (hasFlag('status')) {
      if (state.blocked_until) console.log(`[pdf:queue] cooling down until ${state.blocked_until}`);
      return 0;
    }
    if (state.blocked_until && Date.now() < new Date(state.blocked_until).getTime()) {
      console.log(`[pdf:queue] cooling down after a failure - not running before ${state.blocked_until}`);
      return 3;
    }
    if (left === 0) {
      console.log('[pdf:queue] nothing to do.');
      return 0;
    }

    // Same set-up as syncIndia: Indian-IP downloads through the single browser session of the bid reader.
    process.env.PREFER_BID_READER_DOWNLOAD = '1';
    env.DISABLE_REMOTE_GEM_FETCH = 'false';
    if (!hasFlag('llm')) env.OPENAI_API_KEY = ''; // no paid OpenAI call per PDF

    const result = await enrichAllPending(db, {
      onlyMatched: false,
      prioritize: true,
      limit: Math.min(numFlag('limit', 25), 60),
      maxTotal: Math.min(numFlag('max-total', 300), 1000),
      deadline: numFlag('max-minutes', 0) > 0 ? Date.now() + numFlag('max-minutes', 0) * 60_000 : undefined,
      // gap between PDFs: default 4.5-7 s; --delay-ms=1500 --jitter-ms=500 makes it faster (never below 1 s)
      delayMs: Math.max(1000, numFlag('delay-ms', 4500)),
      jitterMs: numFlag('jitter-ms', 2500),
      maxConsecutiveErrors: numFlag('max-failures', DEFAULT_MAX_FAILURES),
      shard,
    });
    const { failures, ...summary } = result;
    console.log('[pdf:queue] sitting result:', { ...summary, failedBids: failures.length, ownProblem: failures.filter((f) => f.bidSpecific).length });
    for (const f of failures.slice(0, 5)) console.log(`[pdf:queue]   failed ${f.bid ?? f.id}: ${f.error.slice(0, 120)}`);
    if (failures.length > 5) console.log(`[pdf:queue]   ... ${failures.length - 5} more in .pdfqueue-state.json (failed_bids)`);

    const at = new Date().toISOString();
    state.sittings = [...(state.sittings ?? []).slice(-29), { at, ...summary, failedBids: failures.length }];
    state.failed_bids = [...(state.failed_bids ?? []), ...failures.map((f) => ({ at, ...f }))].slice(-KEEP_FAILED_BIDS);
    if (result.stoppedEarly) {
      state.blocked_until = new Date(Date.now() + COOLDOWN_HOURS * 3600_000).toISOString();
      state.last_error = `${numFlag('max-failures', DEFAULT_MAX_FAILURES)} GeM failures in a row - GeM may be blocking us`;
      await saveState(state);
      console.log(`[pdf:queue] stopped: GeM kept failing. Cooling down until ${state.blocked_until}.`);
      return 2;
    }
    state.blocked_until = null;
    state.last_error = null;
    await saveState(state);
    if (result.capReached || result.timeUp) console.log('[pdf:queue] more bids are waiting - the next sitting continues from here.');
    return 0;
  } finally {
    await db.end();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error('[pdf:queue] failed:', err);
    process.exit(1);
  });
