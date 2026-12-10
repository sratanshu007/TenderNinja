import { describe, expect, it } from 'vitest';
import {
  canStart,
  childEnv,
  emptyState,
  isBlockedCode,
  runSession,
  splitBudget,
  type StepRequest,
} from '../src/services/automation/session.js';

const MIN = 60_000;

/** Fake clock + fake steps: each step "takes" the minutes given for its name and returns the given exit code. */
function harness(plan: Partial<Record<string, { minutes: number; code?: number | null; throws?: boolean }>>) {
  let t = Date.UTC(2026, 11, 9, 6, 0, 0);
  const requests: StepRequest[] = [];
  const logs: string[] = [];
  return {
    requests,
    logs,
    deps: {
      now: () => t,
      log: (m: string) => logs.push(m),
      run: async (req: StepRequest) => {
        requests.push(req);
        const p = plan[req.name] ?? { minutes: 0, code: 0 };
        t += p.minutes * MIN;
        if (p.throws) throw new Error('boom');
        return { code: p.code ?? 0 };
      },
    },
  };
}
const cfg = { sessionMinutes: 60, cooldownHours: 6 };

describe('session budget', () => {
  it('splits 60 minutes into listing / matched PDFs / import+matching / PDF queue', () => {
    expect(splitBudget(60)).toEqual({ listing: 20, matched: 15, overhead: 3, queue: 22 });
  });
  it('still gives every step something in a short session', () => {
    const b = splitBudget(15);
    expect(b.listing).toBeGreaterThanOrEqual(1);
    expect(b.matched).toBeGreaterThanOrEqual(1);
    expect(b.queue).toBeGreaterThanOrEqual(0);
    expect(b.listing + b.matched + b.overhead + b.queue).toBe(15);
  });
});

describe('cooldown gate', () => {
  it('may start when nothing ran yet', () => {
    expect(canStart(emptyState(), Date.now()).ok).toBe(true);
  });
  it('waits until the cooldown is over', () => {
    const now = Date.UTC(2026, 11, 9, 12, 0, 0);
    const state = { next_allowed_at: new Date(now + 90 * MIN).toISOString(), sessions: [] };
    expect(canStart(state, now)).toEqual({ ok: false, waitMinutes: 90 });
    expect(canStart(state, now + 90 * MIN).ok).toBe(true);
  });
  it('treats exit codes 2 and 3 as "GeM is blocking / cooling down"', () => {
    expect([0, 1, 2, 3, null].map(isBlockedCode)).toEqual([false, false, true, true, false]);
  });
});

describe('one session', () => {
  it('runs listing, import, matching and the PDF queue, then starts the 6 hour cooldown', async () => {
    const h = harness({ listing: { minutes: 20 }, import: { minutes: 1 }, matched: { minutes: 14 }, queue: { minutes: 20 } });
    const { state, record } = await runSession(cfg, emptyState(), h.deps);
    expect(record.steps.map((s) => s.name)).toEqual(['listing', 'import', 'matched', 'queue']);
    expect(record.blocked).toBe(false);
    // listing 20 min, matched 15 min, the queue gets what is left of the hour (60 - 20 - 1 - 14 = 25)
    expect(h.requests.map((r) => [r.name, r.maxMinutes])).toEqual([['listing', 20], ['import', 0], ['matched', 15], ['queue', 25]]);
    const ended = new Date(record.ended).getTime();
    expect(new Date(state.next_allowed_at!).getTime() - ended).toBe(6 * 60 * MIN);
    expect(state.sessions).toHaveLength(1);
  });

  it('after a block: no more GeM steps, but matching still runs (database only) and the cooldown starts', async () => {
    const h = harness({ listing: { minutes: 3, code: 2 }, import: { minutes: 1 }, matched: { minutes: 1 } });
    const { state, record } = await runSession(cfg, emptyState(), h.deps);
    expect(record.blocked).toBe(true);
    expect(h.requests.map((r) => r.name)).toEqual(['listing', 'import', 'matched']); // queue never started
    expect(h.requests[2].matchOnly).toBe(true);
    expect(record.steps.find((s) => s.name === 'queue')?.skipped).toMatch(/cooling down/);
    const waitHours = (new Date(state.next_allowed_at!).getTime() - new Date(record.ended).getTime()) / 3600_000;
    expect(waitHours).toBe(6);
  });

  it('a block in the PDF queue also ends the session with a cooldown', async () => {
    const h = harness({ listing: { minutes: 20 }, matched: { minutes: 10 }, queue: { minutes: 5, code: 2 } });
    const { record } = await runSession(cfg, emptyState(), h.deps);
    expect(record.blocked).toBe(true);
  });

  it('keeps going after an ordinary error in one step', async () => {
    const h = harness({ listing: { minutes: 2, code: 1 }, import: { minutes: 1 } });
    const { record } = await runSession(cfg, emptyState(), h.deps);
    expect(record.blocked).toBe(false);
    expect(record.steps.map((s) => s.name)).toEqual(['listing', 'import', 'matched', 'queue']);
  });

  it('survives a step that crashes', async () => {
    const h = harness({ import: { minutes: 0, throws: true } });
    const { record } = await runSession(cfg, emptyState(), h.deps);
    expect(record.steps.find((s) => s.name === 'import')?.code).toBeNull();
    expect(record.steps).toHaveLength(4);
  });

  it('skips the GeM steps when no time is left, but still matches', async () => {
    const h = harness({ listing: { minutes: 59 }, import: { minutes: 1 } });
    const { record } = await runSession(cfg, emptyState(), h.deps);
    expect(record.steps.find((s) => s.name === 'matched')).toBeDefined();
    expect(h.requests.find((r) => r.name === 'matched')?.matchOnly).toBe(true);
    expect(record.steps.find((s) => s.name === 'queue')?.skipped).toMatch(/no time left/);
  });

  it('keeps only the last 30 sessions in the state', async () => {
    let state = emptyState();
    for (let i = 0; i < 32; i++) state = (await runSession(cfg, state, harness({}).deps)).state;
    expect(state.sessions).toHaveLength(30);
  });
});

describe('childEnv', () => {
  const base = { DATABASE_URL: 'postgres://app', API_KEY: 'k', PORT: '4000', PATH: '/bin' };

  it('keeps the app database url away from the scraper', () => {
    const env = childEnv(base, true);
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.API_KEY).toBeUndefined();
    expect(env.PORT).toBeUndefined();
    expect(env.PATH).toBe('/bin');
  });

  it('leaves the environment alone for the node steps and does not mutate the input', () => {
    expect(childEnv(base, false).DATABASE_URL).toBe('postgres://app');
    childEnv(base, true);
    expect(base.DATABASE_URL).toBe('postgres://app');
  });
});
