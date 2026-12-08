import { env } from '../../config/env.js';

/**
 * AI provider: OpenAI (Chat Completions). File/export names (geminiJson, extractTenderPdfWithGemini)
 * are kept unchanged so existing callers keep working; only the provider behind them changed.
 */
const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';

export async function geminiJson<T = Record<string, unknown>>(
  system: string,
  user: unknown,
  options: { maxTokens?: number; model?: string; fallbackModel?: string; pdfBase64?: string } = {},
): Promise<T> {
  if (!env.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY is not configured');
  }

  const primary = options.model || env.OPENAI_MODEL;
  const models = Array.from(
    new Set(
      [primary, options.fallbackModel, env.OPENAI_FALLBACK_MODEL].filter(
        (m): m is string => Boolean(m && m.trim()),
      ),
    ),
  );

  // OpenAI JSON mode requires the word "JSON" to appear in the messages.
  const systemText = /json/i.test(system) ? system : `${system}\nRespond with a single valid JSON object.`;
  const userText = typeof user === 'string' ? user : JSON.stringify(user);
  const userContent: Record<string, unknown>[] = [{ type: 'text', text: userText }];
  if (options.pdfBase64) {
    userContent.push({
      type: 'file',
      file: { filename: 'tender.pdf', file_data: `data:application/pdf;base64,${options.pdfBase64}` },
    });
  }

  let lastErr: Error | null = null;
  for (const model of models) {
    try {
      const res = await fetch(OPENAI_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemText },
            { role: 'user', content: userContent },
          ],
          response_format: { type: 'json_object' },
          max_completion_tokens: options.maxTokens ?? 2000,
        }),
        signal: AbortSignal.timeout(options.pdfBase64 ? 45_000 : 20_000),
      });
      if (!res.ok) {
        lastErr = new Error(`OpenAI ${model} HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
        continue;
      }
      const data = (await res.json()) as {
        choices?: { message?: { content?: string | null } }[];
      };
      const raw = data.choices?.[0]?.message?.content ?? '{}';
      const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
      const jsonSlice = cleaned.startsWith('{') ? cleaned : (cleaned.match(/\{[\s\S]*\}/)?.[0] ?? cleaned);
      return JSON.parse(jsonSlice || '{}') as T;
    } catch (err) {
      lastErr = err as Error;
    }
  }

  throw lastErr ?? new Error('OpenAI request failed');
}

export const PDF_EXTRACTION_PROMPT = [
  'You are an expert Indian Government Tender PDF parser supporting Hindi and English.',
  'Extract ONLY factual information present in the PDF (including tables, BOQ items, EMD, tender number, department, dates, eligibility criteria, technical specifications).',
  'Format BOTH summary_hi (in clear, natural Hindi Devanagari bullet points for MSMEs) and summary_en (in crisp English bullet points) covering: Item/BOQ, Estimated Value & EMD, Closing Date, Eligibility (Turnover/Experience/MSE/Startup), and Key Documents.',
  'Preserve original Hindi names/terms where present and do NOT guess missing fields (use null).',
  'Return JSON:',
  '{"est_value_rs":number|null,"emd_rs":number|null,"turnover_req_lakh":number|null,"experience_req_years":number|null,',
  '"mse_exemption":boolean|null,"startup_exemption":boolean|null,"mse_preference":boolean|null,',
  '"documents":["required document names"],"summary_hi":"string|null","summary_en":"string|null"}',
].join('\n');

export async function extractTenderPdfWithGemini(title: string, text: string, pdfBase64?: string) {
  return geminiJson<{
    est_value_rs?: number | null;
    emd_rs?: number | null;
    turnover_req_lakh?: number | null;
    experience_req_years?: number | null;
    mse_exemption?: boolean | null;
    startup_exemption?: boolean | null;
    mse_preference?: boolean | null;
    documents?: string[];
    summary_hi?: string | null;
    summary_en?: string | null;
  }>(
    PDF_EXTRACTION_PROMPT,
    `TITLE: ${title}\n\nDOCUMENT EXTRACT:\n${text.slice(0, 12000)}`,
    {
      maxTokens: 4096,
      model: env.OPENAI_PDF_MODEL,
      fallbackModel: env.OPENAI_MODEL,
      pdfBase64,
    },
  );
}
