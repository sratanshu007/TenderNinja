import { cookies } from 'next/headers';
import { BACKEND_URL } from './backend-api';

export interface BackendAdminUser {
  id: string;
  role: string;
  full_name: string | null;
  phone: string;
}

export async function getBackendAdminSession(): Promise<{
  token: string;
  user: BackendAdminUser;
  admin: boolean;
} | null> {
  const store = await cookies();
  const token = store.get('tn_access_token')?.value;
  if (!token || !BACKEND_URL) return null;
  try {
    const res = await fetch(`${BACKEND_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { user?: BackendAdminUser };
    if (!data.user) return null;
    return {
      token,
      user: data.user,
      admin: data.user.role === 'admin',
    };
  } catch {
    return null;
  }
}

export async function adminBackendFetch<T = unknown>(
  path: string,
  token: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${BACKEND_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init.headers as Record<string, string> | undefined),
    },
    cache: 'no-store',
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((json as { error?: string }).error || `HTTP ${res.status}`);
  }
  return json as T;
}
