'use client';
import { createBrowserClient } from '@supabase/ssr';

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

export const supabaseBrowser = () => {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const rawKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  const url = normalizeSupabaseUrl(rawUrl) || 'https://disabled.invalid';
  const key = rawKey.trim().replace(/^["']|["']$/g, '') || 'disabled';
  return createBrowserClient(url, key);
};
