import { backendFetch, backendPublicFetch } from './backendApi';
import type { Lang, Service } from './supabase';
import { baseLang } from './languages';

export const svcName = (s: Service, lang: Lang) => (baseLang(lang) === 'hi' ? s.name_hi : s.name_en);
export const svcDesc = (s: Service, lang: Lang) => (baseLang(lang) === 'hi' ? s.desc_hi : s.desc_en) ?? '';
export const svcUnit = (s: Service, lang: Lang) => (baseLang(lang) === 'hi' ? s.unit_hi : s.unit_en) ?? '';
export const svcPrice = (s: Service) =>
  s.price_min == null ? '' : s.price_max && s.price_max !== s.price_min
    ? `₹${s.price_min.toLocaleString('en-IN')}–${s.price_max.toLocaleString('en-IN')}` : `₹${s.price_min.toLocaleString('en-IN')}`;

export async function fetchServices(): Promise<Service[]> {
  const res = await backendPublicFetch<{ items: Service[] }>('/api/services');
  return res.items ?? [];
}

/** Request bhejo via backend */
export async function requestService(p: { service_code: string; business_id: string; tender_id?: string | null; requested_by: string; note?: string }) {
  try {
    const res = await backendFetch<{ item: { id: string } }>('/api/service-requests', {
      method: 'POST',
      body: JSON.stringify({
        service_code: p.service_code,
        business_id: p.business_id,
        tender_id: p.tender_id ?? null,
        customer_note: p.note?.trim() || null,
      }),
    });
    return { ok: true as const, id: res.item.id };
  } catch (e) {
    const msg = (e as Error)?.message || 'Failed to submit request';
    return { ok: false as const, error: msg.includes('23505') ? 'DUP' : msg };
  }
}
