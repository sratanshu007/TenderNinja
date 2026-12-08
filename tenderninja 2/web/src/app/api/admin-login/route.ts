import { NextResponse } from 'next/server';
import { BACKEND_URL } from '@/lib/backend-api';

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';

  const expectedEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const expectedPassword = process.env.ADMIN_PASSWORD || '';

  if (!expectedEmail || !expectedPassword) {
    return NextResponse.json(
      { error: 'ADMIN_EMAIL / ADMIN_PASSWORD not configured in web/.env' },
      { status: 500 },
    );
  }

  if (email !== expectedEmail || password !== expectedPassword) {
    return NextResponse.json({ error: 'Invalid admin email or password' }, { status: 401 });
  }

  const secret = process.env.ADMIN_LOGIN_SECRET || 'dev-admin-login-secret-change-in-prod-123456';
  const backendRes = await fetch(`${BACKEND_URL}/api/auth/admin-session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, secret }),
    cache: 'no-store',
  });

  const data = (await backendRes.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    user?: unknown;
    error?: string;
  };

  if (!backendRes.ok || !data.access_token) {
    return NextResponse.json(
      { error: data.error || 'Failed to create admin session on backend' },
      { status: backendRes.status || 502 },
    );
  }

  const res = NextResponse.json({
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    user: data.user,
  });
  res.cookies.set('tn_access_token', data.access_token, {
    path: '/',
    maxAge: 86400,
    sameSite: 'lax',
  });
  return res;
}
