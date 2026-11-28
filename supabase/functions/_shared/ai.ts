// TenderNinja — Google Gemini helper (JSON output)
import { env } from './core.ts';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export async function aiJson<T = Record<string, unknown>>(
  system: string,
  user: unknown,
  maxTokens = 2500,
  model = env('GEMINI_MODEL', 'gemini-2.5-flash'),
): Promise<T> {
  const key = env('GEMINI_API_KEY');
  if (!key) throw new Error('GEMINI_API_KEY set nahi hai');

  const userText = typeof user === 'string' ? user : JSON.stringify(user);
  const res = await fetch(`${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: userText }] }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: maxTokens,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }

  const data = await res.json();
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
  // Kabhi-kabhi model markdown code fence ke andar JSON de deta hai
  const cleaned = String(raw).replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  return JSON.parse(cleaned || '{}') as T;
}
