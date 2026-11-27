// Supabase Auth "Send SMS" hook: login OTP SMS ki jagah WhatsApp pe bhejo (DLT ki zaroorat nahi)
import { Webhook } from 'npm:standardwebhooks@1.0.0';
import { env, json } from '../_shared/core.ts';
import { logNotification, sendWaTemplate } from '../_shared/notify.ts';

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
  const r = await sendWaTemplate({
    to: data.user.phone,
    template: env('WA_TPL_OTP', 'tenderninja_otp'),
    lang: env('WA_OTP_LANG', 'en'),
    params: [data.sms.otp],
    urlButtonParam: data.sms.otp, // authentication template ka "Copy code" button
  });
  await logNotification({ profile_id: data.user.id, type: 'otp', channel: 'whatsapp', ok: r.ok, error: r.error });
  if (!r.ok) return json({ error: { http_code: 500, message: 'WhatsApp OTP nahi gaya: ' + r.error } }, 500);
  return json({});
});
