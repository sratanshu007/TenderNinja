/**
 * Logic of the automation: one time-boxed SESSION on GeM, then a COOLDOWN before the next one.
 *
 *   session (default 60 min):  listing  ->  import  ->  match (+ PDFs of matched bids)  ->  PDF queue
 *   then nothing touches GeM for the cooldown (default 6 hours).
 *
 * Kept free of file/process code so it can be tested with a fake clock and fake steps.
 */
export type StepName = 'listing' | 'import' | 'matched' | 'queue';

export interface StepResult {
  name: StepName;
  code: number | null; // process exit code, null when it did not run or crashed
  seconds: number;
  skipped?: string;
}

export interface SessionRecord {
  started: string;
  ended: string;
  blocked: boolean;
  steps: StepResult[];
}

export interface AutomationState {
  next_allowed_at: string | null;
  sessions: SessionRecord[];
}

export interface SessionConfig {
  sessionMinutes: number; // how long one GeM session may take
  cooldownHours: number; // pause after a session (and after a block)
}

export interface StepRequest {
  name: StepName;
  /** Minutes this step may use at most (0 for steps that only touch the database). */
  maxMinutes: number;
  /** For "matched": only match, do not download PDFs (GeM is cooling down). */
  matchOnly?: boolean;
}

export interface SessionDeps {
  now: () => number;
  run: (req: StepRequest) => Promise<{ code: number | null }>;
  log: (message: string) => void;
}

/** Exit codes the GeM-facing scripts use for "GeM is blocking us / still cooling down". */
export const BLOCKED_CODES = [2, 3];
export const isBlockedCode = (code: number | null) => code !== null && BLOCKED_CODES.includes(code);

export const emptyState = (): AutomationState => ({ next_allowed_at: null, sessions: [] });

export function canStart(state: AutomationState, now: number): { ok: boolean; waitMinutes: number } {
  const next = state.next_allowed_at ? new Date(state.next_allowed_at).getTime() : 0;
  if (Number.isFinite(next) && now < next) return { ok: false, waitMinutes: Math.ceil((next - now) / 60_000) };
  return { ok: true, waitMinutes: 0 };
}

/**
 * Splits a session: listing gets a third, matched-bid PDFs a quarter, 3 minutes go to import and matching,
 * and the PDF queue gets what is left.
 */
export function splitBudget(sessionMinutes: number) {
  const listing = Math.max(1, Math.round(sessionMinutes / 3));
  const matched = Math.max(1, Math.round(sessionMinutes / 4));
  const overhead = Math.min(3, Math.max(1, Math.round(sessionMinutes / 20)));
  return { listing, matched, overhead, queue: Math.max(0, sessionMinutes - listing - matched - overhead) };
}

export async function runSession(
  cfg: SessionConfig,
  state: AutomationState,
  deps: SessionDeps,
): Promise<{ state: AutomationState; record: SessionRecord }> {
  const started = deps.now();
  const end = started + cfg.sessionMinutes * 60_000;
  const budget = splitBudget(cfg.sessionMinutes);
  const steps: StepResult[] = [];
  let blocked = false;
  const minutesLeft = () => Math.floor((end - deps.now()) / 60_000);

  const exec = async (req: StepRequest, usesGem: boolean) => {
    if (usesGem && blocked) {
      steps.push({ name: req.name, code: null, seconds: 0, skipped: 'GeM is cooling down after a block' });
      deps.log(`[automation] ${req.name}: skipped (GeM is cooling down)`);
      return;
    }
    if (usesGem && req.maxMinutes < 1) {
      steps.push({ name: req.name, code: null, seconds: 0, skipped: 'no time left in this session' });
      deps.log(`[automation] ${req.name}: skipped (no time left)`);
      return;
    }
    const t0 = deps.now();
    deps.log(`[automation] ${req.name}: start${usesGem ? ` (up to ${req.maxMinutes} min)` : ''}`);
    let code: number | null = null;
    try {
      code = (await deps.run(req)).code;
    } catch (err) {
      deps.log(`[automation] ${req.name}: crashed: ${(err as Error).message}`);
    }
    steps.push({ name: req.name, code, seconds: Math.round((deps.now() - t0) / 1000) });
    deps.log(`[automation] ${req.name}: finished with code ${code}`);
    if (usesGem && isBlockedCode(code)) {
      blocked = true;
      deps.log('[automation] GeM looks like it is blocking us - no more GeM steps in this session.');
    }
  };

  await exec({ name: 'listing', maxMinutes: Math.min(budget.listing, minutesLeft()) }, true);
  await exec({ name: 'import', maxMinutes: 0 }, false); // database only: always runs
  // Matching is database only, so it always runs; the PDFs of matched bids need GeM (and some minutes left).
  const matchedMinutes = Math.min(budget.matched, Math.max(0, minutesLeft() - 1));
  const matchOnly = blocked || matchedMinutes < 1;
  await exec({ name: 'matched', maxMinutes: matchedMinutes, matchOnly }, !matchOnly);
  await exec({ name: 'queue', maxMinutes: Math.max(0, minutesLeft()) }, true);

  const ended = deps.now();
  const record: SessionRecord = {
    started: new Date(started).toISOString(),
    ended: new Date(ended).toISOString(),
    blocked,
    steps,
  };
  const next: AutomationState = {
    next_allowed_at: new Date(ended + cfg.cooldownHours * 3600_000).toISOString(),
    sessions: [...state.sessions.slice(-29), record],
  };
  deps.log(`[automation] session over. Next session not before ${next.next_allowed_at}`);
  return { state: next, record };
}

/**
 * Environment for a child process. The scraper (Python) keeps its own database in
 * gem_up_etender_scraper/.env; the backend's DATABASE_URL (the app database) must never
 * reach it, or it would query the wrong database.
 */
export function childEnv(base: NodeJS.ProcessEnv, forScraper: boolean): NodeJS.ProcessEnv {
  const env = { ...base };
  if (forScraper) {
    delete env.DATABASE_URL;
    delete env.API_KEY;
    delete env.PORT;
  }
  return env;
}
