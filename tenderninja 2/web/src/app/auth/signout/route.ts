import { NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabase-server';

export async function POST(req: Request) {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    const sb = await supabaseServer();
    await sb.auth.signOut().catch(() => null);
  }
  const res = NextResponse.redirect(new URL('/login', req.url), { status: 303 });
  res.cookies.set('tn_access_token', '', { path: '/', maxAge: 0 });
  return res;
}
