import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

export function normalizeSupabaseUrl(raw: string): string {
  let str = (raw || '').trim().replace(/^["']|["']$/g, '');
  if (!str) return '';
  if (!str.startsWith('http://') && !str.startsWith('https://')) {
    str = 'https://' + str;
  }
  try {
    const u = new URL(str);
    const projectMatch = u.pathname.match(/\/project\/([a-z0-9_-]+)/i);
    if (projectMatch && (u.hostname.includes('supabase.com') || u.hostname.includes('supabase.co'))) {
      return `https://${projectMatch[1]}.supabase.co`;
    }
    if (u.hostname.endsWith('.supabase.co')) {
      return `https://${u.hostname}`;
    }
    return u.origin;
  } catch {
    return str.replace(/\/+$/, '');
  }
}

export async function supabaseServer() {
  const store = await cookies();
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const rawKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';
  const url = normalizeSupabaseUrl(rawUrl) || 'https://disabled.invalid';
  const key = rawKey.trim().replace(/^["']|["']$/g, '') || 'disabled';
  return createServerClient(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Server Component se set nahi ho sakta — theek hai
        }
      },
    },
  });
}

/** Login + admin role check (sirf Supabase profiles.role = 'admin' se verify). */
export async function requireAdmin() {
  const sb = await supabaseServer();
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL && !process.env.SUPABASE_URL) {
    return { sb, user: null, admin: false, debug: null as string | null };
  }
  const { data } = await sb.auth.getUser();
  if (!data.user) return { sb, user: null, admin: false, debug: null as string | null };
  const [{ data: p, error: pErr }, { data: rpcAdmin, error: rpcErr }] = await Promise.all([
    sb.from('profiles').select('role').eq('id', data.user.id).maybeSingle(),
    sb.rpc('is_admin'),
  ]);
  const admin = p?.role === 'admin' || rpcAdmin === true;
  const debug = !admin
    ? `uid=${data.user.id} | role=${p?.role ?? 'null'} | pErr=${pErr?.message ?? 'none'} | rpc=${String(rpcAdmin)} | rpcErr=${rpcErr?.message ?? 'none'}`
    : null;
  return { sb, user: data.user, admin, debug };
}
