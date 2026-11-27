// TenderNinja — WhatsApp Cloud API + Expo push
import { db, env } from './core.ts';

export const waEnabled = () => !!(env('WA_TOKEN') && env('WA_PHONE_NUMBER_ID'));

/** Template params me newline/tab/4+ spaces allowed nahi hote */
export const waClean = (s: unknown, max = 900) =>
  String(s ?? '').replace(/[\n\r\t]+/g, ' ').replace(/ {4,}/g, ' ').trim().slice(0, max);

export async function sendWaTemplate(opts: {
  to: string;
  template: string;
  lang: string;
  params: string[];
  urlButtonParam?: string; // authentication / URL button templates ke liye
}): Promise<{ ok: boolean; error?: string; id?: string }> {
  if (!waEnabled()) return { ok: false, error: 'WhatsApp configured nahi' };
  const to = String(opts.to || '').replace(/\D/g, '');
  if (to.length < 10) return { ok: false, error: 'WhatsApp number galat' };
  const components: Record<string, unknown>[] = [
    { type: 'body', parameters: opts.params.map((p) => ({ type: 'text', text: waClean(p) })) },
  ];
  if (opts.urlButtonParam) {
    components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: opts.urlButtonParam }] });
  }
  const res = await fetch(`https://graph.facebook.com/v21.0/${env('WA_PHONE_NUMBER_ID')}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('WA_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: to.length === 10 ? '91' + to : to,
      type: 'template',
      template: { name: opts.template, language: { code: opts.lang }, components },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: JSON.stringify(data?.error ?? data).slice(0, 300) };
  return { ok: true, id: data?.messages?.[0]?.id };
}

/** Template naam + language. Har bhasha ka template Meta pe alag approve hota hai:
 *  WA_TPL_LANGS me jo bhashayein approved hain wahi use hongi, baaki ke liye Hindi/English fallback. */
export type TplKind = 'digest' | 'reminder' | 'corrigendum' | 'service' | 'client_report' | 'consultant_digest' | 'doc_expiry';
export function template(kind: TplKind, lang: string) {
  const names: Record<TplKind, string> = {
    digest: env('WA_TPL_DIGEST', 'tender_daily_digest'),
    reminder: env('WA_TPL_REMINDER', 'tender_deadline_reminder'),
    corrigendum: env('WA_TPL_CORRIGENDUM', 'tender_corrigendum'),
    service: env('WA_TPL_SERVICE', 'service_request_lead'),
    client_report: env('WA_TPL_CLIENT_REPORT', 'client_daily_report'),
    consultant_digest: env('WA_TPL_CONSULTANT_DIGEST', 'consultant_daily_digest'),
    doc_expiry: env('WA_TPL_DOC_EXPIRY', 'document_expiry'),
  };
  return { name: names[kind], lang: waLang(lang) };
}

/** App bhasha → approved WhatsApp template bhasha */
export function waLang(lang: string): string {
  const approved = env('WA_TPL_LANGS', 'hi,en').split(',').map((x) => x.trim());
  if (approved.includes(lang)) return lang;
  return ['mr', 'pa', 'hi'].includes(lang) && approved.includes('hi') ? 'hi' : approved.includes('en') ? 'en' : approved[0];
}

export async function sendPush(profileIds: string[], title: string, body: string, data: Record<string, unknown> = {}) {
  const ids = [...new Set(profileIds.filter(Boolean))];
  if (!ids.length) return 0;
  const { data: tokens } = await db.from('push_tokens').select('token').in('profile_id', ids);
  const messages = (tokens ?? []).map((t) => ({ to: t.token, title, body, data, sound: 'default' }));
  if (!messages.length) return 0;
  for (let i = 0; i < messages.length; i += 100) {
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(messages.slice(i, i + 100)),
    }).catch(() => null);
  }
  return messages.length;
}

export async function logNotification(row: {
  business_id?: string | null;
  profile_id?: string | null;
  type: string;
  channel: 'whatsapp' | 'push';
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
