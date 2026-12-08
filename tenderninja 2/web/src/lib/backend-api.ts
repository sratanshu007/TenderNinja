export const BACKEND_URL = (
  process.env.NEXT_PUBLIC_BACKEND_URL ||
  process.env.BACKEND_URL ||
  (process.env.NODE_ENV !== 'production' ? 'http://localhost:4000' : '')
).replace(/\/$/, '');

const WEB_ACCESS_KEY = 'tn.backend.accessToken';
const WEB_REFRESH_KEY = 'tn.backend.refreshToken';

export function getWebBackendToken(): string {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(WEB_ACCESS_KEY) || '';
}

export function setWebBackendTokens(access: string, refresh: string) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(WEB_ACCESS_KEY, access);
  window.localStorage.setItem(WEB_REFRESH_KEY, refresh);
  document.cookie = `tn_access_token=${encodeURIComponent(access)}; path=/; max-age=86400; SameSite=Lax`;
}

export function clearWebBackendTokens() {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(WEB_ACCESS_KEY);
  window.localStorage.removeItem(WEB_REFRESH_KEY);
  document.cookie = 'tn_access_token=; path=/; max-age=0; SameSite=Lax';
}

export async function backendRequest<T = unknown>(
  path: string,
  init: RequestInit & { token?: string } = {},
): Promise<T> {
  if (!BACKEND_URL) {
    throw new Error('BACKEND_URL is not configured');
  }
  const { token, headers, ...rest } = init;
  const authToken = token || getWebBackendToken();
  const res = await fetch(`${BACKEND_URL}${path}`, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      ...(headers as Record<string, string> | undefined),
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((json as { error?: string }).error || `HTTP ${res.status}`);
  }
  return json as T;
}
