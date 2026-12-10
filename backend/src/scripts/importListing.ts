import 'dotenv/config';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { getPool } from '../db/pool.js';
import { insertListingRows } from '../services/tenders/listingImport.js';
import type { ScraperTenderRow } from '../services/tenders/scraperBridge.js';

/**
 * Brings the GeM listing from the scraper database into the app database (public.tenders), in chunks.
 *
 *   npm run import:listing                 import everything not imported yet
 *   npm run import:listing -- --dry-run    only count, change nothing
 *   npm run import:listing -- --reset      forget the cursor and start from the first scraper row
 *
 * INSERT-ONLY: tenders already in public.tenders are never changed. Safe to run again and again; the cursor
 * (last scraper row id handled) is saved in backend/.import-state.json only after a chunk is stored.
 */
const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..'); // backend/src/scripts -> repo root
const SCRAPER_DIR = path.join(REPO_ROOT, 'gem_up_etender_scraper');
const PYTHON = [
  path.join(SCRAPER_DIR, '.venv', 'bin', 'python'),
  path.join(SCRAPER_DIR, '.venv', 'Scripts', 'python.exe'),
].find((p) => existsSync(p));
const STATE_FILE = path.resolve(__dirname, '../../.import-state.json');

const hasFlag = (name: string) => process.argv.includes(`--${name}`);
function numFlag(name: string, fallback: number): number {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
  const val = arg ? Number(arg.split('=')[1]) : NaN;
  return Number.isFinite(val) && val > 0 ? Math.floor(val) : fallback;
}

async function loadCursor(): Promise<number> {
  try {
    const s = JSON.parse(await readFile(STATE_FILE, 'utf8')) as { last_id?: number };
    return Number.isFinite(s.last_id) ? Number(s.last_id) : 0;
  } catch {
    return 0;
  }
}
const saveCursor = (lastId: number) => writeFile(STATE_FILE, JSON.stringify({ last_id: lastId, saved_at: new Date().toISOString() }, null, 2));

async function main() {
  if (!PYTHON) {
    throw new Error(`Scraper Python not found. Expected ${path.join(SCRAPER_DIR, '.venv', 'Scripts', 'python.exe')}`);
  }
  const dryRun = hasFlag('dry-run');
  const chunk = Math.min(numFlag('chunk', 2000), 10000);
  let after = hasFlag('reset') ? 0 : await loadCursor();

  // The scraper reads its own database from gem_up_etender_scraper/.env, not from the backend's.
  const scraperEnv = { ...process.env };
  delete scraperEnv.DATABASE_URL;
  delete scraperEnv.API_KEY;
  delete scraperEnv.PORT;

  const db = dryRun ? null : getPool();
  const totals = { fetched: 0, usable: 0, inserted: 0, alreadyThere: 0, chunks: 0 };
  console.log(`[import:listing] starting after scraper row id ${after}${dryRun ? ' (dry run)' : ''}`);
  try {
    for (;;) {
      const dir = await mkdtemp(path.join(os.tmpdir(), 'tn-import-'));
      try {
        const out = path.join(dir, 'rows.ndjson');
        const { stdout } = await execFileAsync(
          PYTHON,
          ['-m', 'app.export_listing', '--after-id', String(after), '--limit', String(chunk), '--out', out],
          { cwd: SCRAPER_DIR, env: scraperEnv, maxBuffer: 10 * 1024 * 1024, timeout: 10 * 60_000 },
        );
        const summary = JSON.parse(stdout.trim().split(/\r?\n/).filter(Boolean).pop() ?? '{}') as {
          fetched: number; exported: number; max_id: number;
        };
        const text = await readFile(out, 'utf8').catch(() => '');
        const rows = text.split('\n').filter(Boolean).map((l) => JSON.parse(l) as ScraperTenderRow);

        totals.chunks++;
        totals.fetched += summary.fetched;
        if (db) {
          const r = await insertListingRows(db, rows);
          totals.usable += r.usable;
          totals.inserted += r.inserted;
          totals.alreadyThere += r.alreadyThere;
          await saveCursor(summary.max_id); // only after the chunk is safely stored
        } else {
          totals.usable += rows.length;
        }
        after = summary.max_id;
        console.log(`[import:listing] chunk ${totals.chunks}: read ${summary.fetched}, open ${rows.length}, up to scraper id ${after}`);
        if (summary.fetched < chunk) break;
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => null);
      }
    }
  } finally {
    if (db) await db.end();
  }
  console.log('[import:listing] done:', totals);
}

main().catch((err) => {
  console.error('[import:listing] failed:', err);
  process.exit(1);
});
