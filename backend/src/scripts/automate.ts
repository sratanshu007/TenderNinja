import 'dotenv/config';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, appendFileSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  childEnv,
  canStart,
  emptyState,
  runSession,
  type AutomationState,
  type StepRequest,
} from '../services/automation/session.js';

/**
 * One GeM session (default 60 min), then a cooldown (default 6 hours), over and over.
 *
 *   npm run automate                  start a session if the cooldown is over, otherwise just exit
 *   npm run automate -- --loop        stay running and start a session whenever the cooldown is over
 *   npm run automate -- --status      show when the next session may start
 *   npm run automate -- --dry-run     show the plan and the commands, run nothing
 *   npm run automate -- --reset       forget the cooldown (use after fixing a set-up problem; GeM was not touched)
 *
 * Flags: --session-minutes=60  --cooldown-hours=6  --visible (show Chrome; default is hidden)
 *
 * Session: 1) listing (python -m app.backfill)  2) import into the app database  3) matching + PDFs of matched bids
 * 4) PDF queue for everything else. Each step keeps to its own time box; when GeM blocks us (or a step says so) no
 * further GeM step runs and the cooldown starts at once. Progress: backend/.automation-state.json, log: backend/logs/.
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.resolve(__dirname, '../..');
const REPO_ROOT = path.resolve(BACKEND_DIR, '..');
const SCRAPER_DIR = path.join(REPO_ROOT, 'gem_up_etender_scraper');
const PYTHON = [
  path.join(SCRAPER_DIR, '.venv', 'Scripts', 'python.exe'),
  path.join(SCRAPER_DIR, '.venv', 'bin', 'python'),
].find((p) => existsSync(p)) ?? path.join(SCRAPER_DIR, '.venv', 'Scripts', 'python.exe');
const STATE_FILE = path.join(BACKEND_DIR, '.automation-state.json');
const LOCK_FILE = path.join(BACKEND_DIR, '.automation.lock');
const LOG_DIR = path.join(BACKEND_DIR, 'logs');
const LOCK_STALE_MS = 3 * 3600_000;

const hasFlag = (name: string) => process.argv.includes(`--${name}`);
function numFlag(name: string, fallback: number): number {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
  const val = arg ? Number(arg.split('=')[1]) : NaN;
  return Number.isFinite(val) && val > 0 ? val : fallback;
}

function log(message: string) {
  const line = `${new Date().toISOString()} ${message}`;
  console.log(line);
  try {
    mkdirSync(LOG_DIR, { recursive: true });
    appendFileSync(path.join(LOG_DIR, 'automation.log'), line + '\n');
  } catch {
    /* logging must never stop the automation */
  }
}

async function loadState(): Promise<AutomationState> {
  try {
    const s = JSON.parse(await readFile(STATE_FILE, 'utf8')) as AutomationState;
    return { next_allowed_at: s.next_allowed_at ?? null, sessions: Array.isArray(s.sessions) ? s.sessions : [] };
  } catch {
    return emptyState();
  }
}

async function backfillComplete(): Promise<boolean> {
  try {
    const s = JSON.parse(await readFile(path.join(SCRAPER_DIR, 'backfill_state.json'), 'utf8')) as { complete?: boolean };
    return s.complete === true;
  } catch {
    return false;
  }
}

/** The command that performs one step. */
async function commandFor(req: StepRequest, visible: boolean) {
  switch (req.name) {
    case 'listing': {
      const fresh = await backfillComplete(); // once the backfill is complete only NEW bids are fetched
      const args = ['-m', 'app.backfill', '--pages', '500', '--max-minutes', String(Math.max(1, req.maxMinutes)),
        visible ? '--no-headless' : '--headless'];
      if (fresh) args.push('--fresh');
      return { cmd: PYTHON, args, cwd: SCRAPER_DIR, shell: false };
    }
    case 'import':
      return { cmd: 'npx', args: ['tsx', 'src/scripts/importListing.ts'], cwd: BACKEND_DIR, shell: true };
    case 'matched': {
      const args = ['tsx', 'src/scripts/syncIndia.ts', '--enrich-only', '--max-total=300', `--max-minutes=${Math.max(1, req.maxMinutes)}`];
      if (req.matchOnly) args.push('--match-only');
      return { cmd: 'npx', args, cwd: BACKEND_DIR, shell: true };
    }
    case 'queue':
      return {
        cmd: 'npx',
        args: ['tsx', 'src/scripts/pdfQueue.ts', `--max-minutes=${Math.max(1, req.maxMinutes)}`, '--max-total=1000'],
        cwd: BACKEND_DIR,
        shell: true,
      };
  }
}

function runProcess(cmd: string, args: string[], cwd: string, shell: boolean, timeoutMs: number): Promise<{ code: number | null }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, shell, windowsHide: true, env: childEnv(process.env, path.resolve(cwd) === path.resolve(SCRAPER_DIR)) });
    const tee = (d: Buffer) => {
      const text = d.toString();
      process.stdout.write(text);
      try {
        mkdirSync(LOG_DIR, { recursive: true });
        appendFileSync(path.join(LOG_DIR, 'automation.log'), text);
      } catch {
        /* ignore */
      }
    };
    child.stdout?.on('data', tee);
    child.stderr?.on('data', tee);
    // Safety net only: every step keeps to its own time box. Kill the whole process tree if one hangs.
    const timer = setTimeout(() => {
      log(`[automation] step exceeded ${Math.round(timeoutMs / 60000)} min - killing it`);
      if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F']);
      else child.kill('SIGKILL');
    }, timeoutMs);
    child.on('error', (err) => {
      clearTimeout(timer);
      log(`[automation] could not start: ${err.message}`);
      resolve({ code: null });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code });
    });
  });
}

async function acquireLock(): Promise<boolean> {
  try {
    const info = JSON.parse(await readFile(LOCK_FILE, 'utf8')) as { started: number };
    if (Date.now() - info.started < LOCK_STALE_MS) return false; // another automation is running
  } catch {
    /* no lock */
  }
  await writeFile(LOCK_FILE, JSON.stringify({ pid: process.pid, started: Date.now() }));
  return true;
}

async function once(): Promise<void> {
  const sessionMinutes = numFlag('session-minutes', 60);
  const cooldownHours = numFlag('cooldown-hours', 6);
  const visible = hasFlag('visible');
  const state = await loadState();

  if (hasFlag('reset')) {
    await writeFile(STATE_FILE, JSON.stringify(emptyState(), null, 2));
    console.log('Cooldown cleared. The next `npm run automate` starts a session at once.');
    return;
  }

  if (hasFlag('status')) {
    const c = canStart(state, Date.now());
    console.log(c.ok ? 'A session may start now.' : `Cooling down: next session in ~${c.waitMinutes} min (${state.next_allowed_at}).`);
    const last = state.sessions[state.sessions.length - 1];
    if (last) console.log('Last session:', JSON.stringify(last));
    return;
  }

  if (hasFlag('dry-run')) {
    const { splitBudget } = await import('../services/automation/session.js');
    console.log('Plan:', { sessionMinutes, cooldownHours, budget: splitBudget(sessionMinutes), visible });
    for (const req of [
      { name: 'listing', maxMinutes: splitBudget(sessionMinutes).listing },
      { name: 'import', maxMinutes: 0 },
      { name: 'matched', maxMinutes: splitBudget(sessionMinutes).matched },
      { name: 'queue', maxMinutes: splitBudget(sessionMinutes).queue },
    ] as StepRequest[]) {
      const c = await commandFor(req, visible);
      console.log(`${req.name}: ${c.cmd} ${c.args.join(' ')}   (in ${c.cwd})`);
    }
    return;
  }

  const gate = canStart(state, Date.now());
  if (!gate.ok) {
    console.log(`[automation] cooling down - next session in ~${gate.waitMinutes} min.`);
    return;
  }
  if (!(await acquireLock())) {
    console.log('[automation] another automation run is already active - exiting.');
    return;
  }
  try {
    const result = await runSession({ sessionMinutes, cooldownHours }, state, {
      now: () => Date.now(),
      log,
      run: async (req) => {
        const c = await commandFor(req, visible);
        const timeoutMs = (Math.max(1, req.maxMinutes) + 10) * 60_000;
        return runProcess(c.cmd, c.args, c.cwd, c.shell, timeoutMs);
      },
    });
    await writeFile(STATE_FILE, JSON.stringify(result.state, null, 2));
  } finally {
    await rm(LOCK_FILE, { force: true }).catch(() => null);
  }
}

async function main() {
  if (!hasFlag('loop')) return once();
  log('[automation] loop mode: checking every 5 minutes. Stop with Ctrl+C.');
  for (;;) {
    await once().catch((err) => log(`[automation] error: ${(err as Error).message}`));
    await new Promise((r) => setTimeout(r, 5 * 60_000));
  }
}

main().catch((err) => {
  console.error('[automation] failed:', err);
  process.exit(1);
});
