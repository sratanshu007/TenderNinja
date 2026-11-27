// TenderNinja — shared helpers (DB client, auth checks, responses, run logs)
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const env = (k: string, d = ''): string => Deno.env.get(k) ?? d;

export const db: SupabaseClient = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
});

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

/** Cron se aayi request? (x-cron-secret header) */
export function isCron(req: Request): boolean {
  const s = env('CRON_SECRET');
  return !!s && req.headers.get('x-cron-secret') === s;
}

/** App/admin se aayi request ka user (JWT se) */
export async function getUser(req: Request) {
  const auth = req.headers.get('Authorization') ?? '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;
  const { data: profile } = await db.from('profiles').select('*').eq('id', data.user.id).single();
  return { user: data.user, profile };
}

/** Job chalao aur run_logs me likho */
export async function withRunLog(job: string, fn: (stats: Record<string, unknown>, errors: string[]) => Promise<void>) {
  const { data: row } = await db.from('run_logs').insert({ job }).select('id').single();
  const stats: Record<string, unknown> = {};
  const errors: string[] = [];
  try {
    await fn(stats, errors);
  } catch (e) {
    errors.push(String((e as Error)?.message ?? e));
  }
  if (row) {
    await db.from('run_logs').update({
      finished_at: new Date().toISOString(), stats, errors: errors.length ? errors.join(' ; ').slice(0, 4000) : null,
    }).eq('id', row.id);
  }
  return { stats, errors };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Simple concurrency limiter */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

export async function getState<T>(key: string, fallback: T): Promise<T> {
  const { data } = await db.from('job_state').select('value').eq('key', key).maybeSingle();
  return (data?.value as T) ?? fallback;
}
export async function setState(key: string, value: unknown) {
  await db.from('job_state').upsert({ key, value, updated_at: new Date().toISOString() });
}

/** Aaj ki date IST me (YYYY-MM-DD) */
export const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

/** dd-mm-yyyy IST */
export function fmtDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 5.5 * 3600e3);
  return `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
}
