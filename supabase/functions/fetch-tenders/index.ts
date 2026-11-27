// Cron: GeM + UP se naye tenders laao (har run me 25 keywords, cursor aage badhta hai)
import { db, env, getState, isCron, json, setState, sleep, todayIST, withRunLog } from '../_shared/core.ts';
import { fetchUpTenders, GemClient, type RawTender } from '../_shared/sources.ts';
import { safeKw } from '../_shared/matcher.ts';

const PER_RUN = Number(env('GEM_KEYWORDS_PER_RUN', '25'));
const PAGES = Number(env('GEM_PAGES_PER_KEYWORD', '2'));

async function saveTenders(list: RawTender[]) {
  if (!list.length) return { inserted: 0, corrigenda: 0 };
  // Same tender kai keywords se aa sakta hai: merge
  const byKey = new Map<string, RawTender & { kws: Set<string> }>();
  for (const t of list) {
    const k = `${t.source}|${t.external_id}`;
    const cur = byKey.get(k) ?? { ...t, kws: new Set<string>() };
    if (t.keyword) cur.kws.add(safeKw(t.keyword));
    byKey.set(k, cur);
  }
  const all = [...byKey.values()];
  let inserted = 0, corrigenda = 0;
  for (let i = 0; i < all.length; i += 200) {
    const chunk = all.slice(i, i + 200);
    const src = chunk[0].source;
    const { data: existing } = await db.from('tenders').select('id,source,external_id,end_date,keywords_hit')
      .eq('source', src).in('external_id', chunk.map((c) => c.external_id));
    const ex = new Map((existing ?? []).map((e) => [`${e.source}|${e.external_id}`, e]));
    const rows = chunk.map((c) => {
      const old = ex.get(`${c.source}|${c.external_id}`);
      const kws = [...new Set([...(old?.keywords_hit ?? []), ...c.kws])];
      const row: Record<string, unknown> = {
        source: c.source, external_id: c.external_id, title: c.title, ministry: c.ministry ?? null,
        department: c.department ?? null, organisation: c.organisation ?? null, quantity: c.quantity ?? null,
        start_date: c.start_date ?? null, end_date: c.end_date ?? null, doc_url: c.doc_url ?? null,
        link: c.link, keywords_hit: kws, raw: c.raw ?? null,
      };
      if (!old) inserted++;
      // Closing date badli = corrigendum / date extension
      if (old?.end_date && c.end_date && new Date(old.end_date).getTime() !== new Date(c.end_date).getTime()) {
        row.prev_end_date = old.end_date;
        row.corrigendum_at = new Date().toISOString();
        corrigenda++;
      }
      return row;
    });
    const { error } = await db.from('tenders').upsert(rows, { onConflict: 'source,external_id' });
    if (error) throw new Error('tenders upsert: ' + error.message);
  }
  return { inserted, corrigenda };
}

Deno.serve(async (req) => {
  if (!isCron(req)) return json({ error: 'unauthorized' }, 401);

  const { stats } = await withRunLog('fetch-tenders', async (stats, errors) => {
    const { data: biz, error } = await db.rpc('active_businesses');
    if (error) throw new Error(error.message);
    const list = (biz ?? []) as { keywords: string[]; sources: string[] }[];
    const gemKws = [...new Set(list.filter((b) => (b.sources ?? []).includes('GEM')).flatMap((b) => b.keywords ?? []).map(safeKw).filter(Boolean))].sort();
    const wantUp = list.some((b) => (b.sources ?? []).includes('UP'));

    // Cursor: roz 0 se shuru
    const state = await getState<{ date: string; offset: number; upDone: boolean }>('fetch-tenders', { date: '', offset: 0, upDone: false });
    const today = todayIST();
    const hour = new Date(Date.now() + 5.5 * 3600e3).getUTCHours();
    const round = hour < 12 ? 'am' : 'pm';
    const roundKey = today + round;
    if (state.date !== roundKey) Object.assign(state, { date: roundKey, offset: 0, upDone: false });

    // UP e-Tender: round me ek baar
    if (wantUp && !state.upDone && env('UP_ENABLED', 'true') === 'true') {
      try {
        const up = await fetchUpTenders();
        const r = await saveTenders(up);
        Object.assign(stats, { up_fetched: up.length, up_new: r.inserted, up_corrigenda: r.corrigenda });
      } catch (e) {
        errors.push('UP: ' + (e as Error).message);
      }
      state.upDone = true;
    }

    // GeM: is run ke keywords
    const slice = gemKws.slice(state.offset, state.offset + PER_RUN);
    stats.gem_keywords = `${state.offset}-${state.offset + slice.length} of ${gemKws.length}`;
    if (slice.length && env('GEM_ENABLED', 'true') === 'true') {
      const gem = new GemClient();
      const found: RawTender[] = [];
      try {
        await gem.init();
        for (const kw of slice) {
          for (let p = 1; p <= PAGES; p++) {
            try {
              const rows = await gem.search(kw, p);
              found.push(...rows);
              if (rows.length < 10) break;
            } catch (e) {
              errors.push(`GeM "${kw}" p${p}: ${(e as Error).message}`);
              break;
            }
            await sleep(400);
          }
        }
      } catch (e) {
        errors.push('GeM: ' + (e as Error).message);
      }
      const r = await saveTenders(found);
      Object.assign(stats, { gem_fetched: found.length, gem_new: r.inserted, gem_corrigenda: r.corrigenda });
    }
    state.offset += slice.length;
    await setState('fetch-tenders', state);
  });
  return json({ ok: true, stats });
});
