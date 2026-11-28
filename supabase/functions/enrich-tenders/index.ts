// Cron: GeM bid PDF padh ke shartein nikaalo (regex, turant).
// Summary: AI_SUMMARY_MODE=batch (default, 50% sasta, ai-batch job banata hai) ya instant (turant AI call).
import { db, env, isCron, json, pool, withRunLog } from '../_shared/core.ts';
import { parseGemText, pdfText } from '../_shared/gemPdf.ts';
import { aiJson } from '../_shared/ai.ts';
import { applySummary, SUMMARY_SYS, summaryUser } from '../_shared/summary.ts';

const BATCH = Number(env('ENRICH_BATCH', '15'));

Deno.serve(async (req) => {
  if (!isCron(req)) return json({ error: 'unauthorized' }, 401);
  const mode = env('AI_SUMMARY_MODE', 'batch') === 'instant' ? 'instant' : 'batch';
  const { stats } = await withRunLog('enrich-tenders', async (stats, errors) => {
    const { data: list, error } = await db.from('tenders')
      .select('id,title,doc_url,enrich_attempts')
      .eq('source', 'GEM').is('enriched_at', null).lt('enrich_attempts', 3)
      .not('doc_url', 'is', null).neq('keywords_hit', '{}')
      .gt('end_date', new Date().toISOString())
      .order('created_at', { ascending: false }).limit(BATCH);
    if (error) throw new Error(error.message);
    let ok = 0;
    await pool(list ?? [], 3, async (t) => {
      await db.from('tenders').update({ enrich_attempts: (t.enrich_attempts ?? 0) + 1 }).eq('id', t.id);
      try {
        const text = await pdfText(t.doc_url!);
        const rx = parseGemText(text);
        const now = new Date().toISOString();
        if (mode === 'batch') {
          // Shartein abhi save (matching ke liye), summary baad me Batch API se
          await db.from('tenders').update({ ...rx, pdf_text: text.slice(0, 9000), enriched_at: now }).eq('id', t.id);
        } else {
          let ai: Record<string, unknown> = {};
          try {
            const pdfModel = env('GEMINI_PDF_MODEL', 'gemini-3.8-flash');
            try {
              ai = await aiJson(SUMMARY_SYS, summaryUser(t.title, text), 1200, pdfModel);
            } catch {
              ai = await aiJson(SUMMARY_SYS, summaryUser(t.title, text), 1200, env('GEMINI_SUMMARY_MODEL', env('GEMINI_MODEL', 'gemini-2.5-flash')));
            }
          } catch (e) {
            errors.push(`AI ${t.id}: ${(e as Error).message}`);
          }
          await applySummary(t.id, rx, ai, { enriched_at: now });
        }
        ok++;
      } catch (e) {
        errors.push(`PDF ${t.id}: ${(e as Error).message}`);
      }
    });
    Object.assign(stats, { mode, picked: list?.length ?? 0, enriched: ok });
  });
  return json({ ok: true, stats });
});
