import { getEnvPlans } from '../../config/env.js';
import type { DbClient } from '../../db/pool.js';

/** Free trial: 3 keywords, and the user may swap ONE of them, ONE time. */
export const TRIAL_KEYWORD_LIMIT = 3;
export const TRIAL_KEYWORD_CHANGES = 1;

export interface KeywordPolicy {
  tier: string;
  isTrial: boolean;
  limit: number;
  /** Swaps already used on the free trial (always 0 for paid plans). */
  changesUsed: number;
  /** Swaps still available on the free trial; null on paid plans (unlimited). */
  changesLeft: number | null;
}

/** Keywords per tier. Trial (or no subscription) = 3; paid tiers follow the plan table in env. */
export function keywordLimitForTier(tier: string | null | undefined): number {
  const t = (tier || 'trial').toLowerCase();
  if (t === 'trial') return TRIAL_KEYWORD_LIMIT;
  const plan = getEnvPlans().find((p) => p.tier === t);
  if (plan) return plan.keyword_limit;
  if (t === 'enterprise') return Math.max(...getEnvPlans().map((p) => p.keyword_limit));
  return TRIAL_KEYWORD_LIMIT;
}

/** Trim, drop empties, de-duplicate case-insensitively (first spelling wins). */
export function normalizeKeywords(list: readonly string[] | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list ?? []) {
    const kw = String(raw ?? '').trim().replace(/\s+/g, ' ');
    const key = kw.toLowerCase();
    if (!kw || seen.has(key)) continue;
    seen.add(key);
    out.push(kw);
  }
  return out;
}

export type KeywordChangeResult =
  | { ok: true; removed: number; consumesChange: boolean }
  | { ok: false; status: 400 | 403; error: string };

/**
 * Decides whether `next` may replace `current`.
 *  - never more than `limit` keywords
 *  - paid plans: any edit
 *  - free trial: filling empty slots is free; removing/replacing a saved keyword uses the single
 *    swap, and only one keyword can be swapped. After that the keywords are locked.
 */
export function evaluateKeywordChange(opts: {
  policy: Pick<KeywordPolicy, 'isTrial' | 'limit' | 'changesUsed'>;
  current: readonly string[];
  next: readonly string[];
}): KeywordChangeResult {
  const { policy } = opts;
  const current = normalizeKeywords(opts.current);
  const next = normalizeKeywords(opts.next);

  if (next.length > policy.limit) {
    return {
      ok: false,
      status: 400,
      error: policy.isTrial
        ? `Free trial allows only ${policy.limit} keywords. Upgrade a plan to add more.`
        : `Your plan allows only ${policy.limit} keywords.`,
    };
  }
  if (!policy.isTrial) return { ok: true, removed: 0, consumesChange: false };

  const nextSet = new Set(next.map((k) => k.toLowerCase()));
  const removed = current.filter((k) => !nextSet.has(k.toLowerCase())).length;
  if (removed === 0) return { ok: true, removed: 0, consumesChange: false };

  if (policy.changesUsed >= TRIAL_KEYWORD_CHANGES) {
    return {
      ok: false,
      status: 403,
      error: 'Free trial keywords are locked: you have already used your one keyword change. Upgrade a plan to change keywords.',
    };
  }
  if (removed > 1) {
    return {
      ok: false,
      status: 403,
      error: 'On the free trial you can change only 1 keyword, and only once. Keep the other keywords as they are.',
    };
  }
  return { ok: true, removed, consumesChange: true };
}

let columnReady = false;
/** Same self-healing idea as the invoices table: the counter column exists even if the migration was missed. */
async function ensureCounterColumn(db: DbClient) {
  if (columnReady) return;
  try {
    await db.query(
      `alter table public.profiles add column if not exists trial_keyword_changes_used integer not null default 0`,
    );
    columnReady = true;
  } catch (err) {
    // Never block saving keywords because the self-heal failed (permissions, lock). Run
    // supabase/migrations_trial_keyword_lock.sql once instead.
    console.warn('[keywordPolicy] could not ensure trial_keyword_changes_used column:', (err as Error).message);
  }
}

export async function getKeywordPolicy(db: DbClient, userId: string): Promise<KeywordPolicy> {
  await ensureCounterColumn(db);
  const [sub, prof] = await Promise.all([
    db.query<{ tier: string }>(
      `select tier from public.subscriptions where profile_id = $1 order by current_period_end desc limit 1`,
      [userId],
    ),
    db
      .query<{ trial_keyword_changes_used: number }>(
        `select trial_keyword_changes_used from public.profiles where id = $1 limit 1`,
        [userId],
      )
      .catch(() => ({ rows: [] as { trial_keyword_changes_used: number }[] })),
  ]);
  const tier = (sub.rows[0]?.tier || 'trial').toLowerCase();
  const isTrial = tier === 'trial';
  const changesUsed = isTrial ? Number(prof.rows[0]?.trial_keyword_changes_used ?? 0) : 0;
  return {
    tier,
    isTrial,
    limit: keywordLimitForTier(tier),
    changesUsed,
    changesLeft: isTrial ? Math.max(0, TRIAL_KEYWORD_CHANGES - changesUsed) : null,
  };
}

/**
 * Atomically uses up the trial swap. Returns false when it was already used (two requests racing),
 * so a second device can never get a second swap.
 */
export async function consumeTrialKeywordChange(db: DbClient, userId: string): Promise<boolean> {
  const res = await db.query(
    `update public.profiles
        set trial_keyword_changes_used = trial_keyword_changes_used + 1
      where id = $1 and trial_keyword_changes_used < $2
      returning id`,
    [userId, TRIAL_KEYWORD_CHANGES],
  );
  return (res.rowCount ?? 0) > 0;
}
