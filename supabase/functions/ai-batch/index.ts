// Cron (har 20 min): Pending PDF summaries Google Gemini se generate karo
import { db, env, isCron, json, pool, withRunLog } from '../_shared/core.ts';
import { aiJson } from '../_shared/ai.ts';
import { applySummary, SUMMARY_SYS, summaryUser } from '../_shared/summary.ts';

const MAX = Number(env('AI_BATCH_MAX', '30'));

Deno.serve(async (req) => {
  if (!isCron(req)) return json({ error: 'unauthorized' }, 401);
  if (env('AI_SUMMARY_MODE', 'batch') === 'instant') return json({ ok: true, skipped: 'instant mode' });

  const { stats } = await withRunLog('ai-batch', async (stats, errors) => {
    const { data: pending, error } = await db.from('tenders')
      .select('id,title,pdf_text,est_value,emd,turnover_req_lakh,experience_req_years,mse_exemption,startup_exemption,mse_preference')
      .not('pdf_text', 'is', null).is('summary_hi', null)
      .gt('end_date', new Date().toISOString())
      .order('created_at', { ascending: false }).limit(MAX);
    if (error) throw new Error(error.message);

    if (!pending?.length) {
      stats.processed = 0;
      return;
    }

    const model = env('GEMINI_SUMMARY_MODEL', env('GEMINI_MODEL', 'gemini-2.5-flash'));
    let applied = 0;

    await pool(pending, 4, async (t) => {
      try {
        const ai = await aiJson(SUMMARY_SYS, summaryUser(t.title, t.pdf_text ?? ''), 1200, model);
        await applySummary(t.id, t, ai, { pdf_text: null });
        applied++;
      } catch (e) {
        errors.push(`Gemini ${t.id}: ${(e as Error).message}`);
      }
    });

    stats.picked = pending.length;
    stats.applied = applied;
  });
  return json({ ok: true, stats });
});
