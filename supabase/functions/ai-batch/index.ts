// Cron (har 20 min): PDF summaries OpenAI Batch API se (50% sasta).
// Koi batch chal raha ho to uska status dekho; complete ho to results lagao; warna naya batch bhejo.
import { db, env, getState, isCron, json, pool, setState, withRunLog } from '../_shared/core.ts';
import { batchCreate, batchGet, batchResults, chatBody } from '../_shared/ai.ts';
import { applySummary, SUMMARY_SYS, summaryUser } from '../_shared/summary.ts';

const MAX = Number(env('AI_BATCH_MAX', '3000'));
type State = { batch_id: string | null; tender_ids: string[]; created_at: string | null };

Deno.serve(async (req) => {
  if (!isCron(req)) return json({ error: 'unauthorized' }, 401);
  if (env('AI_SUMMARY_MODE', 'batch') === 'instant') return json({ ok: true, skipped: 'instant mode' });

  const { stats } = await withRunLog('ai-batch', async (stats, errors) => {
    const st = await getState<State>('ai-batch', { batch_id: null, tender_ids: [], created_at: null });

    // ---- 1. Chalu batch ka status ----
    if (st.batch_id) {
      const b = await batchGet(st.batch_id);
      stats.batch = `${st.batch_id}: ${b.status}`;
      if (['validating', 'in_progress', 'finalizing', 'cancelling'].includes(b.status)) return; // abhi ruko
      if (b.output_file_id) {
        const results = await batchResults(b.output_file_id);
        const { data: rows } = await db.from('tenders')
          .select('id,est_value,emd,turnover_req_lakh,experience_req_years,mse_exemption,startup_exemption,mse_preference')
          .in('id', st.tender_ids.length ? st.tender_ids : ['00000000-0000-0000-0000-000000000000']);
        let applied = 0;
        await pool(rows ?? [], 10, async (r) => {
          const ai = results.get(r.id);
          if (ai) {
            await applySummary(r.id, r, ai, { pdf_text: null });
            applied++;
          }
        });
        stats.applied = applied;
      } else {
        errors.push(`batch ${st.batch_id} ${b.status}, output nahi mila`);
      }
      // Jinka result nahi aaya unka PDF text hata do (dobara koshish nahi, summary khali rahegi)
      for (let i = 0; i < st.tender_ids.length; i += 200) {
        await db.from('tenders').update({ pdf_text: null }).in('id', st.tender_ids.slice(i, i + 200)).is('summary_hi', null);
      }
      await setState('ai-batch', { batch_id: null, tender_ids: [], created_at: null });
    }

    // ---- 2. Naya batch ----
    const { data: pending, error } = await db.from('tenders')
      .select('id,title,pdf_text')
      .not('pdf_text', 'is', null).is('summary_hi', null)
      .gt('end_date', new Date().toISOString())
      .order('created_at', { ascending: false }).limit(MAX);
    if (error) throw new Error(error.message);
    if (!pending?.length) {
      stats.new_batch = 0;
      return;
    }
    const model = env('OPENAI_SUMMARY_MODEL', env('OPENAI_MODEL', 'gpt-4o-mini'));
    const id = await batchCreate(pending.map((t) => ({
      custom_id: t.id,
      body: chatBody(model, SUMMARY_SYS, summaryUser(t.title, t.pdf_text ?? ''), 1200),
    })));
    await setState('ai-batch', { batch_id: id, tender_ids: pending.map((t) => t.id), created_at: new Date().toISOString() });
    stats.new_batch = pending.length;
    stats.batch_id = id;
  });
  return json({ ok: true, stats });
});
