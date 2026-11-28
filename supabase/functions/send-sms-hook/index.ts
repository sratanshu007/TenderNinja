// Supabase Auth "Send SMS" hook: MSG91 se real SMS OTP bhejo (secrets na hone par dev mode pass-through)
import { Webhook } from 'npm:standardwebhooks@1.0.0';
import { env, json } from '../_shared/core.ts';
import { logNotification } from '../_shared/notify.ts';

Deno.serve(async (req) => {
  const payload = await req.text();
  const secret = env('SEND_SMS_HOOK_SECRET').replace('v1,whsec_', '');
  let data: { user: { id: string; phone: string }; sms: { otp: string } };
  try {
    const wh = new Webhook(secret);
    data = wh.verify(payload, Object.fromEntries(req.headers)) as typeof data;
  } catch (_e) {
    return json({ error: { http_code: 401, message: 'invalid signature' } }, 401);
  }

  const authKey = env('MSG91_AUTH_KEY');
  const templateId = env('MSG91_OTP_TEMPLATE_ID');
  const senderId = env('MSG91_SENDER_ID');

  // Jab tak MSG91 ke secrets set nahi hain, dev/testing OTP (123456) chalne do
  if (!authKey || !templateId) {
    console.warn('[DEV MODE] MSG91_AUTH_KEY / MSG91_OTP_TEMPLATE_ID not set; skipping SMS send.');
    await logNotification({
      profile_id: data.user.id,
      type: 'otp',
      channel: 'sms',
      ok: false,
      error: 'MSG91 secrets not configured (dev test mode)',
    });
    return json({});
  }

  // MSG91 v5 OTP API: bina '+' ke country code ke saath number (jaise 919876543210)
  const mobile = data.user.phone.replace(/\D/g, '');
  let ok = false;
  let errMsg = '';
  try {
    const res = await fetch('https://control.msg91.com/api/v5/otp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        authkey: authKey,
      },
      body: JSON.stringify({
        template_id: templateId,
        mobile,
        otp: data.sms.otp,
        ...(senderId ? { sender: senderId } : {}),
      }),
    });
    const bodyText = await res.text();
    let parsed: { type?: string; message?: string } | null = null;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      // non-json response
    }
    ok = res.ok && parsed?.type !== 'error';
    if (!ok) {
      errMsg = parsed?.message || bodyText || `HTTP ${res.status}`;
    }
  } catch (e) {
    errMsg = (e as Error).message;
  }

  await logNotification({
    profile_id: data.user.id,
    type: 'otp',
    channel: 'sms',
    ok,
    error: ok ? undefined : errMsg,
  });

  if (!ok) {
    return json({ error: { http_code: 500, message: 'MSG91 SMS OTP nahi gaya: ' + errMsg } }, 500);
  }
  return json({});
});
