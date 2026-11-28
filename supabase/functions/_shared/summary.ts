// TenderNinja — GeM PDF summary ka prompt aur result ko tender row me lagana
import { db } from './core.ts';
import type { GemFields } from './gemPdf.ts';

export const SUMMARY_SYS = [
  'Tum Indian government tender documents (Hindi aur English) ke expert ho. Diye gaye GeM bid document se jaankari nikalo.',
  'Tables, BOQ items, EMD, Dates (Publish/Closing/Opening), Eligibility Criteria (Turnover/Experience/MSE/Startup), aur Technical Specifications extract karo.',
  'Original Hindi text preserve karo; translate ya missing content guess mat karo — jo na mile use null rakho.',
  'Sirf JSON do:',
  '{"est_value_rs":number|null,"emd_rs":number|null,"turnover_req_lakh":number|null,"experience_req_years":number|null,',
  '"mse_exemption":boolean|null,"startup_exemption":boolean|null,"mse_preference":boolean|null,',
  '"documents":["zaroori documents ki chhoti list"],',
  '"summary_hi":"Original Hindi/bilingual concise points (BOQ, EMD, dates, eligibility, specs) bina guess kiye",',
  '"summary_en":"Concise English points (BOQ, EMD, dates, eligibility, specs) without guessing missing values"}',
].join('\n');

export const summaryUser = (title: string, text: string) => `TITLE: ${title}\n\nDOCUMENT:\n${text.slice(0, 9000)}`;

const n = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : null);
const b = (v: unknown) => (typeof v === 'boolean' ? v : null);

/** AI result ko tender pe lagao. PDF regex ki values pehle (wo zyada pakki hain), AI sirf khali jagah bhare. */
export async function applySummary(
  tenderId: string,
  current: Partial<GemFields>,
  ai: Record<string, unknown>,
  extra: Record<string, unknown> = {},
) {
  await db.from('tenders').update({
    est_value: current.est_value ?? n(ai.est_value_rs),
    emd: current.emd ?? n(ai.emd_rs),
    turnover_req_lakh: current.turnover_req_lakh ?? n(ai.turnover_req_lakh),
    experience_req_years: current.experience_req_years ?? n(ai.experience_req_years),
    mse_exemption: current.mse_exemption ?? b(ai.mse_exemption),
    startup_exemption: current.startup_exemption ?? b(ai.startup_exemption),
    mse_preference: current.mse_preference ?? b(ai.mse_preference),
    documents: Array.isArray(ai.documents) ? (ai.documents as unknown[]).map(String).slice(0, 15) : null,
    summary_hi: typeof ai.summary_hi === 'string' ? ai.summary_hi : null,
    summary_en: typeof ai.summary_en === 'string' ? ai.summary_en : null,
    ...extra,
  }).eq('id', tenderId);
}
