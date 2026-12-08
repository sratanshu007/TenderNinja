/**
 * Free-trial keyword rules:
 *  - at most TRIAL_KEYWORD_LIMIT keywords
 *  - every keyword slot can be replaced only ONCE (filling an empty slot is free)
 *  - keywords cannot be removed (only replaced), so slot positions never shift
 * `swaps` is the stored map { "<slotIndex>": 1 } of slots that were already replaced.
 */
export const TRIAL_KEYWORD_LIMIT = 3;

export type TrialSwaps = Record<string, number>;

export type TrialKeywordResult =
  | { ok: true; keywords: string[]; swaps: TrialSwaps }
  | { ok: false; code: 'TRIAL_KEYWORD_LIMIT' | 'TRIAL_KEYWORD_SWAP_USED' | 'TRIAL_KEYWORD_REMOVE' | 'TRIAL_KEYWORD_DUPLICATE'; error: string };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function applyTrialKeywordRules(
  oldKeywords: string[] | null | undefined,
  oldSwaps: TrialSwaps | null | undefined,
  requested: string[],
): TrialKeywordResult {
  const prev = (oldKeywords ?? []).map((k) => String(k).trim()).filter(Boolean);
  const next = requested.map((k) => String(k).trim()).filter(Boolean);
  const swaps: TrialSwaps = { ...(oldSwaps ?? {}) };

  if (next.length > TRIAL_KEYWORD_LIMIT) {
    return { ok: false, code: 'TRIAL_KEYWORD_LIMIT', error: `Free trial allows only ${TRIAL_KEYWORD_LIMIT} keywords. Subscribe to add more.` };
  }
  if (new Set(next.map((k) => k.toLowerCase())).size !== next.length) {
    return { ok: false, code: 'TRIAL_KEYWORD_DUPLICATE', error: 'Same keyword cannot be added twice.' };
  }
  if (next.length < prev.length) {
    return { ok: false, code: 'TRIAL_KEYWORD_REMOVE', error: 'In the free trial a keyword can only be replaced (once), not removed.' };
  }

  for (let i = 0; i < prev.length; i++) {
    if (same(prev[i], next[i])) continue;
    if (swaps[String(i)]) {
      return {
        ok: false,
        code: 'TRIAL_KEYWORD_SWAP_USED',
        error: `Keyword "${prev[i]}" was already changed once. In the free trial each keyword can be changed only one time.`,
      };
    }
    swaps[String(i)] = 1;
  }
  return { ok: true, keywords: next, swaps };
}
