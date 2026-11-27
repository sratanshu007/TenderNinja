// TenderNinja — OpenAI helper (JSON output)
import { env } from './core.ts';

/** GPT-5 / o-series reasoning models temperature nahi lete aur max_completion_tokens use karte hain */
const isReasoningModel = (m: string) => /^(gpt-5|o\d)/i.test(m);

/** Chat Completions request body (seedhe call aur Batch API dono ke liye) */
export function chatBody(model: string, system: string, user: unknown, maxTokens: number) {
  const body: Record<string, unknown> = {
    model,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: typeof user === 'string' ? user : JSON.stringify(user) },
    ],
  };
  if (isReasoningModel(model)) {
    body.max_completion_tokens = maxTokens * 3; // reasoning tokens bhi isi me gine jaate hain
    body.reasoning_effort = env('OPENAI_REASONING_EFFORT', 'low');
  } else {
    body.temperature = 0.2;
    body.max_tokens = maxTokens;
  }
  return body;
}

export async function aiJson<T = Record<string, unknown>>(
  system: string, user: unknown, maxTokens = 2500, model = env('OPENAI_MODEL', 'gpt-4o-mini'),
): Promise<T> {
  const key = env('OPENAI_API_KEY');
  if (!key) throw new Error('OPENAI_API_KEY set nahi hai');
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(chatBody(model, system, user, maxTokens)),
  });
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return JSON.parse(data.choices?.[0]?.message?.content ?? '{}') as T;
}

// ---------------- Batch API (24 ghante ke andar, 50% sasta) ----------------
const OA = 'https://api.openai.com/v1';
const auth = () => ({ Authorization: `Bearer ${env('OPENAI_API_KEY')}` });

export async function batchCreate(lines: { custom_id: string; body: Record<string, unknown> }[]): Promise<string> {
  const jsonl = lines.map((l) => JSON.stringify({ custom_id: l.custom_id, method: 'POST', url: '/v1/chat/completions', body: l.body })).join('\n');
  const form = new FormData();
  form.append('purpose', 'batch');
  form.append('file', new Blob([jsonl], { type: 'application/jsonl' }), 'tenderninja-batch.jsonl');
  const up = await fetch(`${OA}/files`, { method: 'POST', headers: auth(), body: form });
  if (!up.ok) throw new Error(`OpenAI file upload ${up.status}: ${(await up.text()).slice(0, 200)}`);
  const file = await up.json();
  const res = await fetch(`${OA}/batches`, {
    method: 'POST',
    headers: { ...auth(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ input_file_id: file.id, endpoint: '/v1/chat/completions', completion_window: '24h' }),
  });
  if (!res.ok) throw new Error(`OpenAI batch create ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).id as string;
}

export async function batchGet(id: string): Promise<{ status: string; output_file_id?: string | null; error_file_id?: string | null }> {
  const res = await fetch(`${OA}/batches/${id}`, { headers: auth() });
  if (!res.ok) throw new Error(`OpenAI batch get ${res.status}`);
  return await res.json();
}

/** Batch output file → custom_id: parsed JSON content */
export async function batchResults(fileId: string): Promise<Map<string, Record<string, unknown>>> {
  const res = await fetch(`${OA}/files/${fileId}/content`, { headers: auth() });
  if (!res.ok) throw new Error(`OpenAI file content ${res.status}`);
  const out = new Map<string, Record<string, unknown>>();
  for (const line of (await res.text()).split('\n')) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      const content = row?.response?.body?.choices?.[0]?.message?.content;
      if (row.custom_id && content) out.set(row.custom_id, JSON.parse(content));
    } catch {
      /* kharab line chhodo */
    }
  }
  return out;
}
