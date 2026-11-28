// TenderNinja — Firebase Cloud Messaging (FCM v1) + Expo Push
import { db, env } from './core.ts';

function b64url(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

let cachedFcmToken: { token: string; exp: number } | null = null;

/** Firebase Service Account se OAuth2 access token (FCM HTTP v1 ke liye) */
async function fcmAccessToken(): Promise<string | null> {
  const email = env('FCM_CLIENT_EMAIL');
  const rawKey = env('FCM_PRIVATE_KEY').replace(/\\n/g, '\n');
  if (!email || !rawKey) return null;
  const now = Math.floor(Date.now() / 1000);
  if (cachedFcmToken && cachedFcmToken.exp > now + 60) return cachedFcmToken.token;

  const pem = rawKey.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s+/g, '');
  const keyDer = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', keyDer, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);

  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claim}`)));
  const jwt = `${header}.${claim}.${b64url(sig)}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${encodeURIComponent(jwt)}`,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) return null;
  cachedFcmToken = { token: data.access_token, exp: now + Number(data.expires_in || 3600) };
  return cachedFcmToken.token;
}

export const fcmEnabled = () => !!(env('FCM_PROJECT_ID') && env('FCM_CLIENT_EMAIL') && env('FCM_PRIVATE_KEY'));

/** Native FCM token par direct FCM HTTP v1 push bhejta hai */
async function sendDirectFcm(token: string, title: string, body: string, data: Record<string, unknown>): Promise<boolean> {
  const projectId = env('FCM_PROJECT_ID');
  const access = await fcmAccessToken();
  if (!projectId || !access) return false;
  const strData: Record<string, string> = {};
  for (const [k, v] of Object.entries(data)) strData[k] = String(v ?? '');
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token,
        notification: { title, body },
        data: strData,
        android: {
          priority: 'high',
          notification: { channel_id: 'tenders', sound: 'default' },
        },
      },
    }),
  });
  return res.ok;
}

/** Expo Push (ExponentPushToken[...]) aur Native FCM dono tokens par push bhejta hai */
export async function sendPush(
  profileIds: string[],
  title: string,
  body: string,
  data: Record<string, unknown> = {},
  logType?: string,
  businessId?: string | null,
) {
  const ids = [...new Set(profileIds.filter(Boolean))];
  if (!ids.length) return 0;
  const { data: rows } = await db.from('push_tokens').select('token,profile_id').in('profile_id', ids);
  const tokens = (rows ?? []) as { token: string; profile_id: string }[];
  if (!tokens.length) return 0;

  const expoTokens = tokens.filter((t) => t.token.startsWith('ExponentPushToken'));
  const fcmTokens = tokens.filter((t) => !t.token.startsWith('ExponentPushToken'));
  let sent = 0;
  let lastErr: string | undefined;

  for (let i = 0; i < expoTokens.length; i += 100) {
    const chunk = expoTokens.slice(i, i + 100).map((t) => ({
      to: t.token, title, body, data, sound: 'default', channelId: 'tenders', priority: 'high',
    }));
    try {
      const r = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(chunk),
      });
      if (r.ok) sent += chunk.length;
      else lastErr = `Expo Push HTTP ${r.status}`;
    } catch (e) {
      lastErr = (e as Error).message;
    }
  }

  for (const t of fcmTokens) {
    try {
      if (await sendDirectFcm(t.token, title, body, data)) sent++;
      else lastErr = fcmEnabled() ? 'FCM send failed' : 'FCM secrets not set';
    } catch (e) {
      lastErr = (e as Error).message;
    }
  }

  if (logType) {
    await logNotification({
      business_id: businessId ?? null,
      profile_id: ids[0],
      type: logType,
      channel: 'push',
      ok: sent > 0,
      payload: { title, body, count: sent },
      error: sent > 0 ? undefined : lastErr,
    });
  }
  return sent;
}

export async function logNotification(row: {
  business_id?: string | null;
  profile_id?: string | null;
  type: string;
  channel: 'sms' | 'push' | 'whatsapp';
  ok: boolean;
  payload?: unknown;
  error?: string;
}) {
  await db.from('notifications').insert({
    business_id: row.business_id ?? null,
    profile_id: row.profile_id ?? null,
    type: row.type,
    channel: row.channel,
    status: row.ok ? 'sent' : 'failed',
    payload: row.payload ?? null,
    error: row.error ?? null,
  });
}
