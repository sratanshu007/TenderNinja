import { env } from '../../config/env.js';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export async function geminiJson<T = Record<string, unknown>>(
  system: string,
  user: unknown,
  options: { maxTokens?: number; model?: string; fallbackModel?: string; pdfBase64?: string } = {},
): Promise<T> {
  if (!env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured');
  }

  const primary = options.model || env.GEMINI_MODEL;
  const models = Array.from(
    new Set(
      [primary, options.fallbackModel, 'gemini-3.5-flash', 'gemini-3-flash-preview', 'gemini-3.7-flash'].filter(
        (m): m is string => Boolean(m && m.trim()),
      ),
    ),
  );

  const userText = typeof user === 'string' ? user : JSON.stringify(user);
  const parts: Record<string, unknown>[] = [{ text: userText }];
  if (options.pdfBase64) {
    parts.push({ inline_data: { mime_type: 'application/pdf', data: options.pdfBase64 } });
  }

  let lastErr: Error | null = null;
  for (const model of models) {
    try {
      const res = await fetch(
        `${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: options.maxTokens ?? 2000,
              responseMimeType: 'application/json',
            },
          }),
          signal: AbortSignal.timeout(options.pdfBase64 ? 30_000 : 12_000),
        },
      );
      if (!res.ok) {
        lastErr = new Error(`Gemini ${model} HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
        continue;
      }
      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const raw = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
      const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
      const jsonSlice = cleaned.startsWith('{') ? cleaned : (cleaned.match(/\{[\s\S]*\}/)?.[0] ?? cleaned);
      return JSON.parse(jsonSlice || '{}') as T;
    } catch (err) {
      lastErr = err as Error;
    }
  }

  throw lastErr ?? new Error('Gemini request failed');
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
      model: env.GEMINI_PDF_MODEL,
      fallbackModel: env.GEMINI_MODEL,
      pdfBase64,
    },
  );
}
