import { createSign } from 'node:crypto';
import { env } from '../../config/env.js';
import type { DbClient } from '../../db/pool.js';

let cachedToken: { token: string; exp: number } | null = null;

function b64url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function getFcmAccessToken(): Promise<string | null> {
  if (!env.FCM_CLIENT_EMAIL || !env.FCM_PRIVATE_KEY || !env.FCM_PROJECT_ID) return null;
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.exp > now + 60) return cachedToken.token;

  const privateKey = env.FCM_PRIVATE_KEY.replace(/\\n/g, '\n');
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(
    JSON.stringify({
      iss: env.FCM_CLIENT_EMAIL,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  );

  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const sig = b64url(signer.sign(privateKey));
  const jwt = `${header}.${claim}.${sig}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${encodeURIComponent(jwt)}`,
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) return null;

  cachedToken = { token: json.access_token, exp: now + (json.expires_in ?? 3600) };
  return cachedToken.token;
}

export async function sendPushNotification(
  db: DbClient,
  opts: {
    profileIds: string[];
    businessId?: string | null;
    type: 'digest' | 'reminder' | 'corrigendum' | 'broadcast' | 'service' | 'billing' | 'doc_expiry' | 'client_report' | 'consultant_digest';
    title: string;
    body: string;
    data?: Record<string, string>;
  },
): Promise<{ sent: number; logged: boolean }> {
  const uniqueIds = [...new Set(opts.profileIds)].filter(Boolean);
  if (!uniqueIds.length) return { sent: 0, logged: false };

  const tokensRes = await db.query<{ token: string }>(
    `select token from public.push_tokens where profile_id = any($1::uuid[])`,
    [uniqueIds],
  );
  const tokens = tokensRes.rows.map((r) => r.token);
  let sent = 0;
  let lastError: string | null = null;

  if (tokens.length) {
    const accessToken = await getFcmAccessToken();
    for (const token of tokens) {
      try {
        if (token.startsWith('ExponentPushToken[')) {
          const r = await fetch('https://exp.host/--/api/v2/push/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ to: token, title: opts.title, body: opts.body, data: opts.data ?? {} }),
          });
          if (r.ok) sent++;
          else lastError = `Expo HTTP ${r.status}`;
        } else if (accessToken) {
          const r = await fetch(
            `https://fcm.googleapis.com/v1/projects/${env.FCM_PROJECT_ID}/messages:send`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                message: {
                  token,
                  notification: { title: opts.title, body: opts.body },
                  data: opts.data ?? {},
                  android: {
                    priority: 'HIGH',
                    notification: {
                      channel_id: 'tenders',
                      sound: 'default',
                    },
                  },
                },
              }),
            },
          );
          if (r.ok) sent++;
          else lastError = `FCM HTTP ${r.status}`;
        }
      } catch (e) {
        lastError = (e as Error).message;
      }
    }
  } else {
    lastError = 'No registered device push tokens';
  }

  // Always log in-app notification so user sees it in Notification Centre
  const targets = opts.type === 'broadcast' ? uniqueIds : [uniqueIds[0]];
  const payloadStr = JSON.stringify({ title: opts.title, body: opts.body, data: opts.data ?? {} });
  const statusStr = sent > 0 ? 'sent' : 'failed';
  for (const uid of targets) {
    await db.query(
      `insert into public.notifications (business_id, profile_id, type, channel, status, payload, error)
       values ($1, $2, $3, 'push', $4, $5, $6)`,
      [opts.businessId ?? null, uid, opts.type, statusStr, payloadStr, sent > 0 ? null : lastError],
    );
  }

  return { sent, logged: true };
}
