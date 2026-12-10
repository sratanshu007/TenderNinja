import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { DbClient } from '../src/db/pool.js';
import { signAccessToken } from '../src/middleware/auth.js';
import { registerAppDataRoutes } from '../src/routes/appData.js';
import { registerAuthRoutes } from '../src/routes/auth.js';
import {
  evaluateKeywordChange,
  keywordLimitForTier,
  normalizeKeywords,
} from '../src/services/billing/keywordPolicy.js';

const trial = (changesUsed = 0) => ({ isTrial: true, limit: 3, changesUsed });

describe('evaluateKeywordChange (pure rules)', () => {
  it('limits by tier: trial 3, starter 5, pro 15, consultant 25', () => {
    expect(keywordLimitForTier('trial')).toBe(3);
    expect(keywordLimitForTier(null)).toBe(3);
    expect(keywordLimitForTier('basic')).toBe(5);
    expect(keywordLimitForTier('pro')).toBe(15);
    expect(keywordLimitForTier('consultant')).toBe(25);
  });

  it('normalizes: trims, collapses spaces, de-duplicates ignoring case', () => {
    expect(normalizeKeywords([' Laptop ', 'laptop', 'CCTV  Camera', ''])).toEqual(['Laptop', 'CCTV Camera']);
  });

  it('trial: first 3 keywords are free, 4th is refused', () => {
    expect(evaluateKeywordChange({ policy: trial(), current: [], next: ['a', 'b', 'c'] }).ok).toBe(true);
    const r = evaluateKeywordChange({ policy: trial(), current: [], next: ['a', 'b', 'c', 'd'] });
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it('trial: swapping exactly one keyword is allowed once and consumes the change', () => {
    const r = evaluateKeywordChange({ policy: trial(0), current: ['a', 'b', 'c'], next: ['a', 'b', 'x'] });
    expect(r).toEqual({ ok: true, removed: 1, consumesChange: true });
  });

  it('trial: swapping two keywords at once is refused', () => {
    const r = evaluateKeywordChange({ policy: trial(0), current: ['a', 'b', 'c'], next: ['a', 'x', 'y'] });
    expect(r).toMatchObject({ ok: false, status: 403 });
  });

  it('trial: a second swap is refused', () => {
    const r = evaluateKeywordChange({ policy: trial(1), current: ['a', 'b', 'x'], next: ['a', 'b', 'z'] });
    expect(r).toMatchObject({ ok: false, status: 403 });
  });

  it('trial: re-saving the same keywords (or a different case) costs nothing', () => {
    expect(evaluateKeywordChange({ policy: trial(1), current: ['a', 'b', 'c'], next: ['A', 'b', 'c'] })).toEqual({
      ok: true, removed: 0, consumesChange: false,
    });
  });

  it('trial: removing then re-adding is not a way around the lock', () => {
    // removal alone already uses the one swap
    expect(evaluateKeywordChange({ policy: trial(0), current: ['a', 'b', 'c'], next: ['a', 'b'] })).toMatchObject({
      ok: true, consumesChange: true,
    });
    expect(evaluateKeywordChange({ policy: trial(1), current: ['a', 'b'], next: ['a', 'b', 'q'] }).ok).toBe(true); // filling a free slot
    expect(evaluateKeywordChange({ policy: trial(1), current: ['a', 'b', 'q'], next: ['a', 'b', 'r'] }).ok).toBe(false);
  });

  it('paid plans: unlimited edits up to the plan limit', () => {
    const pro = { isTrial: false, limit: 15, changesUsed: 0 };
    expect(evaluateKeywordChange({ policy: pro, current: ['a', 'b', 'c'], next: ['x', 'y', 'z'] }).ok).toBe(true);
    expect(evaluateKeywordChange({ policy: pro, current: [], next: Array.from({ length: 16 }, (_, i) => `k${i}`) }).ok).toBe(false);
  });
});

/** Minimal in-memory Postgres stand-in for the few statements these routes issue. */
function fakeDb(tier: string) {
  const state = {
    changesUsed: 0,
    tier,
    businesses: [] as { id: string; owner_id: string; keywords: string[]; created_at: number }[],
  };
  let seq = 0;
  const db: DbClient = {
    async query(text: string, params: unknown[] = []) {
      const q = text.replace(/\s+/g, ' ').trim().toLowerCase();
      const rows = (r: unknown[]) => ({ rows: r, rowCount: r.length }) as never;
      if (q.startsWith('alter table')) return rows([]);
      if (q.startsWith('select tier from public.subscriptions')) return rows([{ tier: state.tier }]);
      if (q.startsWith('select trial_keyword_changes_used')) return rows([{ trial_keyword_changes_used: state.changesUsed }]);
      if (q.startsWith('update public.profiles set trial_keyword_changes_used')) {
        if (state.changesUsed < Number(params[1])) {
          state.changesUsed += 1;
          return rows([{ id: params[0] }]);
        }
        return rows([]);
      }
      if (q.startsWith('select keywords from public.businesses where owner_id')) {
        const mine = state.businesses.filter((b) => b.owner_id === params[0]).sort((a, b) => b.created_at - a.created_at);
        return rows(mine.slice(0, 1).map((b) => ({ keywords: b.keywords })));
      }
      if (q.startsWith('select keywords from public.businesses where id')) {
        const b = state.businesses.find((x) => x.id === params[0] && x.owner_id === params[1]);
        return rows(b ? [{ keywords: b.keywords }] : []);
      }
      if (q.startsWith('insert into public.businesses')) {
        const b = { id: `b${++seq}`, owner_id: String(params[0]), keywords: params[2] as string[], created_at: seq };
        state.businesses.push(b);
        return rows([b]);
      }
      if (q.startsWith('update public.businesses set name')) {
        const b = state.businesses.find((x) => x.id === params[0] && x.owner_id === params[1]);
        if (!b) return rows([]);
        if (params[3]) b.keywords = params[3] as string[];
        return rows([b]);
      }
      if (q.startsWith('update public.businesses set active')) return rows([]);
      throw new Error(`unexpected SQL in test: ${q.slice(0, 80)}`);
    },
  };
  return { db, state };
}

async function setup(tier: string) {
  const { db, state } = fakeDb(tier);
  const app = Fastify();
  registerAppDataRoutes(app, db);
  await app.ready();
  const token = await signAccessToken({ id: 'u1', role: 'msme', sessionId: 's1' });
  const auth = { authorization: `Bearer ${token}` };
  const post = (keywords: string[]) =>
    app.inject({ method: 'POST', url: '/api/businesses', headers: auth, payload: { name: 'Acme', keywords } });
  const patch = (id: string, keywords: string[]) =>
    app.inject({ method: 'PATCH', url: `/api/businesses/${id}`, headers: auth, payload: { keywords } });
  return { app, state, post, patch, auth };
}

describe('business routes enforce the keyword plan', () => {
  it('free trial: 3 keywords, one swap of one keyword, then locked', async () => {
    const { post, patch, state } = await setup('trial');
    expect((await post(['a', 'b', 'c', 'd'])).statusCode).toBe(400);

    const created = await post(['laptop', 'printer', 'cctv']);
    expect(created.statusCode).toBe(201);
    const id = created.json().item.id as string;

    // two at once -> refused, nothing consumed
    const two = await patch(id, ['laptop', 'x', 'y']);
    expect(two.statusCode).toBe(403);
    expect(state.changesUsed).toBe(0);

    // one swap -> ok, consumed
    const one = await patch(id, ['laptop', 'printer', 'router']);
    expect(one.statusCode).toBe(200);
    expect(state.changesUsed).toBe(1);

    // another swap -> locked
    const again = await patch(id, ['laptop', 'printer', 'switch']);
    expect(again.statusCode).toBe(403);
    expect(again.json().error).toMatch(/locked/i);
    expect(state.businesses[0].keywords).toEqual(['laptop', 'printer', 'router']);

    // saving the form again without touching keywords still works
    expect((await patch(id, ['laptop', 'printer', 'router'])).statusCode).toBe(200);
  });

  it('free trial: deleting the business and starting over does not reset the lock', async () => {
    const { post, patch } = await setup('trial');
    const id = (await post(['a', 'b', 'c'])).json().item.id as string;
    expect((await patch(id, ['a', 'b', 'd'])).statusCode).toBe(200); // the one swap

    // a "fresh" business with a completely new set is a swap of 3 -> refused
    expect((await post(['x', 'y', 'z'])).statusCode).toBe(403);
    // same keywords as before is fine
    expect((await post(['a', 'b', 'd'])).statusCode).toBe(201);
  });

  it('paid plan: edit freely up to the plan limit', async () => {
    const { post, patch } = await setup('basic'); // Starter = 5 keywords
    const id = (await post(['a', 'b', 'c', 'd', 'e'])).json().item.id as string;
    expect((await patch(id, ['v', 'w', 'x', 'y', 'z'])).statusCode).toBe(200);
    expect((await patch(id, ['1', '2', '3', '4', '5', '6'])).statusCode).toBe(400);
  });

  it('PATCH for somebody else\'s business is a 404 and consumes nothing', async () => {
    const { patch, state } = await setup('trial');
    expect((await patch('nope', ['a'])).statusCode).toBe(404);
    expect(state.changesUsed).toBe(0);
  });
});

describe('/api/auth/me reports the keyword rules', () => {
  it('trial shows limit 3 and 1 change left; consultant tier is no longer treated as trial', async () => {
    for (const [tier, limit, left] of [['trial', 3, 1], ['consultant', 25, null], ['pro', 15, null]] as const) {
      const { db } = fakeDb(tier);
      const wrapped: DbClient = {
        async query(text: string, params?: unknown[]) {
          const q = text.replace(/\s+/g, ' ').trim().toLowerCase();
          if (q.includes('from public.profiles where id')) {
            return { rows: [{ id: 'u1', role: 'msme' }], rowCount: 1 } as never;
          }
          if (q.includes('select tier, status, current_period_end, client_limit')) {
            return { rows: [{ tier, status: 'active', current_period_end: new Date(Date.now() + 86400000).toISOString(), client_limit: 1 }], rowCount: 1 } as never;
          }
          return db.query(text, params);
        },
      };
      const app = Fastify();
      registerAuthRoutes(app, wrapped);
      await app.ready();
      const token = await signAccessToken({ id: 'u1', role: 'msme', sessionId: 's1' });
      const res = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${token}` } });
      expect(res.statusCode).toBe(200);
      expect(res.json().features.keyword_limit).toBe(limit);
      expect(res.json().features.keyword_changes_left).toBe(left);
    }
  });
});

import { canRunManualScrape } from '../src/services/tenders/dailyFetch.js';

describe('manual (laptop) scrape gate', () => {
  const none = { okToday: false, failedToday: 0, lastRunAt: null };
  it('allows the first run of the day at any time of day', () => {
    expect(canRunManualScrape(none, false)).toEqual({ allowed: true, reason: 'due' });
  });
  it('refuses a second run after a success, and a retry after a failure, unless forced', () => {
    expect(canRunManualScrape({ ...none, okToday: true }, false).reason).toBe('already_fetched_today');
    expect(canRunManualScrape({ ...none, failedToday: 1 }, false).reason).toBe('already_attempted_today');
    expect(canRunManualScrape({ ...none, failedToday: 1 }, true).allowed).toBe(true);
  });
});
