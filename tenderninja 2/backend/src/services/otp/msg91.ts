import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env.js';

/** Normalizes Indian mobile numbers to +91XXXXXXXXXX or throws on invalid format */
export function normalizeIndianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  const ten = digits.length === 12 && digits.startsWith('91')
    ? digits.slice(2)
    : digits.length === 11 && digits.startsWith('0')
      ? digits.slice(1)
      : digits;
  if (!/^[6-9]\d{9}$/.test(ten)) {
    throw new Error('Invalid 10-digit Indian mobile number');
  }
  return `+91${ten}`;
}

export function generateOtp(): string {
  return String(randomInt(100_000, 1_000_000));
}

export function hashOtp(phone: string, otp: string): string {
  return createHmac('sha256', env.OTP_SECRET).update(`${phone}:${otp}`).digest('hex');
}

export function verifyOtpHash(phone: string, otp: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashOtp(phone, otp), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

/** Sends OTP via MSG91 v5 API; returns dev mode flag if MSG91 credentials are not yet configured */
export async function sendMsg91Otp(phone: string, otp: string): Promise<{ ok: boolean; devMode: boolean; error?: string }> {
  if (!env.MSG91_AUTH_KEY || !env.MSG91_OTP_TEMPLATE_ID) {
    if (env.NODE_ENV === 'production') {
      return { ok: false, devMode: false, error: 'MSG91 credentials missing in production' };
    }
    return { ok: true, devMode: true };
  }

  const mobile = phone.replace(/\D/g, '');
  const res = await fetch('https://control.msg91.com/api/v5/otp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      authkey: env.MSG91_AUTH_KEY,
    },
    body: JSON.stringify({
      template_id: env.MSG91_OTP_TEMPLATE_ID,
      mobile,
      otp,
      ...(env.MSG91_SENDER_ID ? { sender: env.MSG91_SENDER_ID } : {}),
    }),
  });

  const text = await res.text();
  let parsed: { type?: string; message?: string } | null = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    // non-json response
  }
  const ok = res.ok && parsed?.type !== 'error';
  return {
    ok,
    devMode: false,
    error: ok ? undefined : parsed?.message || text || `MSG91 HTTP ${res.status}`,
  };
}
