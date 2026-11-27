import { supabase, type Lang, type Service } from './supabase';
import { baseLang } from './languages';

export const svcName = (s: Service, lang: Lang) => (baseLang(lang) === 'hi' ? s.name_hi : s.name_en);
export const svcDesc = (s: Service, lang: Lang) => (baseLang(lang) === 'hi' ? s.desc_hi : s.desc_en) ?? '';
export const svcUnit = (s: Service, lang: Lang) => (baseLang(lang) === 'hi' ? s.unit_hi : s.unit_en) ?? '';
export const svcPrice = (s: Service) =>
  s.price_min == null ? '' : s.price_max && s.price_max !== s.price_min
    ? `₹${s.price_min.toLocaleString('en-IN')}–${s.price_max.toLocaleString('en-IN')}` : `₹${s.price_min.toLocaleString('en-IN')}`;

export async function fetchServices(): Promise<Service[]> {
  const { data } = await supabase.from('services').select('*').eq('active', true).order('sort');
  return (data ?? []) as Service[];
}

/** Request bhejo + admin ko WhatsApp. 'DUP' = pehle se khuli request */
export async function requestService(p: { service_code: string; business_id: string; tender_id?: string | null; requested_by: string; note?: string }) {
  const { data, error } = await supabase.from('service_requests').insert({
    service_code: p.service_code, business_id: p.business_id, tender_id: p.tender_id ?? null,
    requested_by: p.requested_by, customer_note: p.note?.trim() || null,
  }).select('id').single();
  if (error) return { ok: false as const, error: error.code === '23505' ? 'DUP' : error.message };
  supabase.functions.invoke('service-notify', { body: { request_id: data.id } }).catch(() => null);
  return { ok: true as const, id: data.id as string };
}
