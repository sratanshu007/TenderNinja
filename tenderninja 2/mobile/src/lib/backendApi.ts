import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { supabase } from './supabase';

const ACCESS_KEY = 'tn.backend.accessToken';
const REFRESH_KEY = 'tn.backend.refreshToken';

export const BACKEND_URL = (
  process.env.EXPO_PUBLIC_BACKEND_URL ||
  (typeof __DEV__ !== 'undefined' && !__DEV__ ? 'https://tenderninja-backend.onrender.com' : '')
)
  .trim()
  .replace(/\/$/, '');

export function resolveBackendUrl(): string {
  if (BACKEND_URL) {
    if (typeof __DEV__ !== 'undefined' && !__DEV__) {
      if (!BACKEND_URL.startsWith('https://')) {
        throw new Error('Production EXPO_PUBLIC_BACKEND_URL must use HTTPS');
      }
      if (/^https:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|0\.0\.0\.0)(:|\/|$)/i.test(BACKEND_URL)) {
        throw new Error('Production EXPO_PUBLIC_BACKEND_URL cannot point to localhost');
      }
    }
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      const devHost = Constants.expoConfig?.hostUri?.split(':')[0];
      if (
        devHost &&
        !/^(localhost|127\.0\.0\.1)$/i.test(devHost) &&
        /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(BACKEND_URL)
      ) {
        return BACKEND_URL.replace(/\/\/(localhost|127\.0\.0\.1)/i, `//${devHost}`);
      }
    }
    return BACKEND_URL;
  }
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    const rawHost =
      Constants.expoConfig?.hostUri ||
      (Constants as { expoGoConfig?: { debuggerHost?: string } }).expoGoConfig?.debuggerHost ||
      '';
    const devHost = rawHost.split(':')[0];
    if (devHost) return `http://${devHost}:4000`;
  }
  return '';
}

export async function getBackendTokens() {
  const [access, refresh] = await Promise.all([
    AsyncStorage.getItem(ACCESS_KEY),
    AsyncStorage.getItem(REFRESH_KEY),
  ]);
  return { access, refresh };
}

export async function setBackendTokens(access: string, refresh: string) {
  await Promise.all([
    AsyncStorage.setItem(ACCESS_KEY, access),
    AsyncStorage.setItem(REFRESH_KEY, refresh),
  ]);
}

export async function clearBackendTokens() {
  await Promise.all([
    AsyncStorage.removeItem(ACCESS_KEY),
    AsyncStorage.removeItem(REFRESH_KEY),
  ]);
}

async function getActiveAccessToken(): Promise<{ token: string | null; source: 'backend' | 'supabase' | null }> {
  const { access } = await getBackendTokens();
  if (access) return { token: access, source: 'backend' };
  const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
  if (data.session?.access_token) return { token: data.session.access_token, source: 'supabase' };
  return { token: null, source: null };
}

async function refreshSession(source: 'backend' | 'supabase' | null): Promise<string | null> {
  if (source === 'supabase' || !source) {
    const { data, error } = await supabase.auth.refreshSession().catch(() => ({
      data: { session: null },
      error: new Error('Session refresh failed'),
    }));
    if (!error && data.session?.access_token) {
      return data.session.access_token;
    }
    if (source === 'supabase') return null;
  }

  const base = resolveBackendUrl();
  if (!base) return null;
  const { refresh } = await getBackendTokens();
  if (!refresh) return null;
  const res = await fetch(`${base}/api/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refresh }),
  });
  if (!res.ok) {
    await clearBackendTokens();
    return null;
  }
  const data = (await res.json()) as { access_token: string; refresh_token: string };
  await setBackendTokens(data.access_token, data.refresh_token);
  return data.access_token;
}

/** Set when the configured backend URL redirects to another address that answers correctly. */
let redirectedBase: string | null = null;

async function isMissingTokenError(res: Response): Promise<boolean> {
  try {
    const body = (await res.clone().json()) as { error?: string };
    return /missing bearer token/i.test(body?.error ?? '');
  } catch {
    return false;
  }
}

/** Origin of the redirect target, only if it is https and the same site (same host or same parent domain). */
export function sameSiteRedirectBase(base: string, finalUrl: string | undefined | null): string | null {
  if (!finalUrl) return null;
  try {
    const from = new URL(base);
    const to = new URL(finalUrl);
    if (to.origin === from.origin) return null;
    if (to.protocol !== 'https:') return null;
    const site = (h: string) => h.split('.').slice(-2).join('.');
    if (to.hostname !== from.hostname && site(to.hostname) !== site(from.hostname)) return null;
    const basePath = from.pathname.replace(/\/$/, '');
    return `${to.origin}${basePath}`;
  } catch {
    return null;
  }
}

export async function backendPublicFetch<T = unknown>(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const base = resolveBackendUrl();
  if (!base) {
    throw new Error('EXPO_PUBLIC_BACKEND_URL is not configured');
  }
  const ctrl = new AbortController();
  const timeoutMs = init.timeoutMs ?? 45000;
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const signal = init.signal ?? ctrl.signal;
  try {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers as Record<string, string> | undefined),
      },
      signal,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((json as { error?: string }).error || `HTTP ${res.status}`);
    }
    return json as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function backendFetch<T = unknown>(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const base = resolveBackendUrl();
  if (!base) {
    throw new Error('EXPO_PUBLIC_BACKEND_URL is not configured');
  }
  const active = await getActiveAccessToken();
  let access = active.token;
  let source = active.source;

  if (!access) {
    access = await refreshSession(null);
    if (!access) {
      throw new Error('Session expired or not signed in. Please sign in again.');
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
    Authorization: `Bearer ${access}`,
  };

  const ctrl = new AbortController();
  const timeoutMs = init.timeoutMs ?? 45000;
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const signal = init.signal ?? ctrl.signal;

  try {
    const effectiveBase = redirectedBase ?? base;
    let res = await fetch(`${effectiveBase}${path}`, { ...init, headers, signal });
    if (res.status === 401 && (await isMissingTokenError(res))) {
      // The token was sent but never reached the server: the backend URL redirects
      // (e.g. http -> https or another host) and Android drops Authorization on redirects.
      const alt = sameSiteRedirectBase(effectiveBase, res.url);
      if (alt) {
        res = await fetch(`${alt}${path}`, { ...init, headers, signal });
        if (res.status !== 401) redirectedBase = alt;
      }
      if (res.status === 401 && (await isMissingTokenError(res))) {
        throw new Error(
          `Login token did not reach the server. The backend address (${effectiveBase}) is redirecting or a proxy ` +
            `removes the Authorization header. Set EXPO_PUBLIC_BACKEND_URL to the final https address of the backend.`,
        );
      }
    }
    if (res.status === 401) {
      const refreshed = await refreshSession(source);
      if (!refreshed) {
        throw new Error('Session expired. Please sign in again.');
      }
      headers.Authorization = `Bearer ${refreshed}`;
      res = await fetch(`${redirectedBase ?? base}${path}`, { ...init, headers, signal });
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((json as { error?: string }).error || `HTTP ${res.status}`);
    }
    return json as T;
  } finally {
    clearTimeout(timer);
  }
}
