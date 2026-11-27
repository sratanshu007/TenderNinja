// Cron: businesses ke liye matching (har run me chhota batch; jo 3 ghante se match nahi hue)
import { db, env, isCron, json, withRunLog } from '../_shared/core.ts';
import { type Business, matchMany } from '../_shared/matcher.ts';

const BATCH = Number(env('MATCH_BATCH', '12'));

Deno.serve(async (req) => {
  if (!isCron(req)) return json({ error: 'unauthorized' }, 401);
  const { stats } = await withRunLog('match-tenders', async (stats, errors) => {
    const cutoff = Date.now() - 3 * 3600e3;
    const { data, error } = await db.rpc('active_businesses');
    if (error) throw new Error(error.message);
    const due = ((data ?? []) as (Business & { last_matched_at: string | null })[])
      .filter((b) => !b.last_matched_at || new Date(b.last_matched_at).getTime() < cutoff)
      .sort((a, b) => (a.last_matched_at ? new Date(a.last_matched_at).getTime() : 0) - (b.last_matched_at ? new Date(b.last_matched_at).getTime() : 0))
      .slice(0, BATCH);
    const res = await matchMany(due, 4);
    for (const r of res) if ('error' in r && r.error) errors.push(`${r.id}: ${r.error}`);
    Object.assign(stats, {
      businesses: due.length,
      matches: res.reduce((s, r) => s + (('inserted' in r && r.inserted) || 0), 0),
      rejected: res.reduce((s, r) => s + (('rejected' in r && r.rejected) || 0), 0),
    });
  });
  return json({ ok: true, stats });
});
