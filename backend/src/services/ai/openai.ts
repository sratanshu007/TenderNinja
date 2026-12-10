import { env } from '../../config/env.js';

/** True when an OpenAI key is configured. Every AI feature degrades gracefully when it is not. */
export function llmConfigured(): boolean {
  return Boolean(env.OPENAI_API_KEY && env.OPENAI_API_KEY.trim());
}

/** Reasoning-style models (o-series, gpt-5) only accept the default temperature. */
function supportsTemperature(model: string): boolean {
  return !/^(o\d|gpt-5)/i.test(model.trim());
}

interface ChatCompletion {
  choices?: { message?: { content?: string | null } }[];
}

/**
 * Asks OpenAI for one JSON object (Chat Completions, JSON mode).
 * `pdfBase64` is sent as a PDF file input, so scanned / Hindi bid documents are read by the model itself.
 */
export async function llmJson<T = Record<string, unknown>>(
  system: string,
  user: unknown,
  options: { maxTokens?: number; model?: string; fallbackModel?: string; pdfBase64?: string } = {},
): Promise<T> {
  if (!llmConfigured()) {
    throw new Error('OPENAI_API_KEY is not configured');
  }

  const primary = options.model || env.OPENAI_MODEL;
  const models = Array.from(
    new Set([primary, options.fallbackModel, env.OPENAI_MODEL].filter((m): m is string => Boolean(m && m.trim()))),
  );

  const userText = typeof user === 'string' ? user : JSON.stringify(user);
  const content: Record<string, unknown>[] = [{ type: 'text', text: userText }];
  if (options.pdfBase64) {
    content.push({
      type: 'file',
      file: { filename: 'tender.pdf', file_data: `data:application/pdf;base64,${options.pdfBase64}` },
    });
  }
  const baseUrl = env.OPENAI_BASE_URL.replace(/\/$/, '');

  let lastErr: Error | null = null;
  for (const model of models) {
    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.OPENAI_API_KEY}` },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: `${system}\n\nRespond with a single valid JSON object and nothing else.` },
            { role: 'user', content },
          ],
          response_format: { type: 'json_object' },
          max_completion_tokens: options.maxTokens ?? 2000,
          ...(supportsTemperature(model) ? { temperature: 0.1 } : {}),
        }),
        signal: AbortSignal.timeout(options.pdfBase64 ? 45_000 : 20_000),
      });
      if (!res.ok) {
        lastErr = new Error(`OpenAI ${model} HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
        continue;
      }
      const data = (await res.json()) as ChatCompletion;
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

export interface TenderPdfExtraction {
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
}

export async function extractTenderPdfWithLLM(title: string, text: string, pdfBase64?: string) {
  return llmJson<TenderPdfExtraction>(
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
