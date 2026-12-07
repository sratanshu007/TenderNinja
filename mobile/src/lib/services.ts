import { backendFetch, backendPublicFetch } from './backendApi';
import type { Lang, Service } from './supabase';
import { baseLang } from './languages';

export const svcName = (s: Service, lang: Lang) => (baseLang(lang) === 'hi' ? s.name_hi : s.name_en);
export const svcDesc = (s: Service, lang: Lang) => (baseLang(lang) === 'hi' ? s.desc_hi : s.desc_en) ?? '';
export const svcUnit = (s: Service, lang: Lang) => (baseLang(lang) === 'hi' ? s.unit_hi : s.unit_en) ?? '';
export const svcPrice = (s: Service) =>
  s.price_min == null ? '' : s.price_max && s.price_max !== s.price_min
    ? `₹${s.price_min.toLocaleString('en-IN')}–${s.price_max.toLocaleString('en-IN')}` : `₹${s.price_min.toLocaleString('en-IN')}`;

export const CATALOG_SERVICES: Service[] = [
  {
    code: 'bid_filing',
    name_hi: 'बिड सेवा: टेंडर हम भरेंगे',
    name_en: 'Bid Seva: we file your bid',
    desc_hi: 'डॉक्युमेंट जांच, तकनीकी और फाइनेंशियल बिड पोर्टल पर अपलोड',
    desc_en: 'Document check, technical and financial bid uploaded on the portal',
    price_min: 1599,
    price_max: 2999,
    unit_hi: 'प्रति टेंडर',
    unit_en: 'per tender',
    icon: 'hand-right-outline',
    needs_tender: true,
    sort: 1,
  },
  {
    code: 'gem_registration',
    name_hi: 'GeM सेलर रजिस्ट्रेशन',
    name_en: 'GeM seller registration',
    desc_hi: 'GeM पर नया अकाउंट, प्रोफ़ाइल और बैंक वेरिफ़िकेशन',
    desc_en: 'New GeM account, profile and bank verification',
    price_min: 999,
    price_max: 1999,
    unit_hi: 'एक बार',
    unit_en: 'one time',
    icon: 'receipt-outline',
    needs_tender: false,
    sort: 2,
  },
  {
    code: 'gem_catalog',
    name_hi: 'GeM प्रोडक्ट कैटलॉग लिस्टिंग',
    name_en: 'GeM product catalogue listing',
    desc_hi: 'प्रोडक्ट/सर्विस GeM पर लिस्ट और अप्रूव कराना',
    desc_en: 'List and get products/services approved on GeM',
    price_min: 499,
    price_max: 999,
    unit_hi: 'प्रति प्रोडक्ट',
    unit_en: 'per product',
    icon: 'pricetags-outline',
    needs_tender: false,
    sort: 3,
  },
  {
    code: 'vendor_assessment',
    name_hi: 'GeM वेंडर असेसमेंट (OEM)',
    name_en: 'GeM vendor assessment (OEM)',
    desc_hi: 'OEM के लिए QCI वेंडर असेसमेंट की तैयारी और फ़ाइलिंग',
    desc_en: 'Prepare and file the QCI vendor assessment for OEMs',
    price_min: 2999,
    price_max: 5999,
    unit_hi: 'एक बार',
    unit_en: 'one time',
    icon: 'shield-checkmark-outline',
    needs_tender: false,
    sort: 4,
  },
  {
    code: 'dsc',
    name_hi: 'डिजिटल सिग्नेचर (DSC Class 3)',
    name_en: 'Digital signature (DSC Class 3)',
    desc_hi: 'टेंडर के लिए Class 3 DSC, 2 साल वैलिडिटी',
    desc_en: 'Class 3 DSC for tenders, 2-year validity',
    price_min: 1499,
    price_max: 2499,
    unit_hi: 'एक बार',
    unit_en: 'one time',
    icon: 'key-outline',
    needs_tender: false,
    sort: 5,
  },
  {
    code: 'emd_bg',
    name_hi: 'EMD / बैंक गारंटी सहायता',
    name_en: 'EMD / bank guarantee help',
    desc_hi: 'EMD छूट, बैंक गारंटी फ़ॉर्मेट और बैंक से बात',
    desc_en: 'EMD exemption, bank guarantee format and bank coordination',
    price_min: 999,
    price_max: 2499,
    unit_hi: 'प्रति टेंडर',
    unit_en: 'per tender',
    icon: 'wallet-outline',
    needs_tender: true,
    sort: 6,
  },
  {
    code: 'price_analysis',
    name_hi: 'L1 प्राइस एनालिसिस',
    name_en: 'L1 price analysis',
    desc_hi: 'पुराने रिज़ल्ट देखकर सही रेट सुझाव',
    desc_en: 'Suggested rate based on past results',
    price_min: 999,
    price_max: 1999,
    unit_hi: 'प्रति टेंडर',
    unit_en: 'per tender',
    icon: 'bar-chart-outline',
    needs_tender: true,
    sort: 7,
  },
  {
    code: 'iso_cert',
    name_hi: 'ISO / BIS सर्टिफ़िकेशन सहायता',
    name_en: 'ISO / BIS certification help',
    desc_hi: 'ISO 9001, 14001, BIS आदि के लिए कंसल्टिंग',
    desc_en: 'Consulting for ISO 9001, 14001, BIS and more',
    price_min: 4999,
    price_max: 14999,
    unit_hi: 'प्रति सर्टिफ़िकेट',
    unit_en: 'per certificate',
    icon: 'ribbon-outline',
    needs_tender: false,
    sort: 8,
  },
  {
    code: 'expert_call',
    name_hi: 'टेंडर एक्सपर्ट से कॉल',
    name_en: 'Call with a tender expert',
    desc_hi: '30 मिनट कॉल: शर्तें, डॉक्युमेंट, रणनीति',
    desc_en: '30-minute call: conditions, documents, strategy',
    price_min: 499,
    price_max: 999,
    unit_hi: 'प्रति कॉल',
    unit_en: 'per call',
    icon: 'call-outline',
    needs_tender: false,
    sort: 9,
  },
];

export async function fetchServices(): Promise<Service[]> {
  try {
    const res = await backendPublicFetch<{ items: Service[] }>('/api/services');
    const remote = res.items ?? [];
    if (!remote.length) return CATALOG_SERVICES;
    const byCode = new Map(remote.map((s) => [s.code, s]));
    const merged = CATALOG_SERVICES.map((c) => byCode.get(c.code) ?? c);
    for (const r of remote) {
      if (!CATALOG_SERVICES.some((c) => c.code === r.code)) merged.push(r);
    }
    return merged;
  } catch {
    return CATALOG_SERVICES;
  }
}

/** Request bhejo via backend (agar remote DB me naya service_code na ho to existing code + note ke saath bhejta hai) */
export async function requestService(p: { service_code: string; business_id: string; tender_id?: string | null; requested_by: string; note?: string }) {
  const cleanNote = p.note?.trim() || null;
  try {
    const res = await backendFetch<{ item: { id: string } }>('/api/service-requests', {
      method: 'POST',
      body: JSON.stringify({
        service_code: p.service_code,
        business_id: p.business_id,
        tender_id: p.tender_id ?? null,
        customer_note: cleanNote,
      }),
    });
    return { ok: true as const, id: res.item.id };
  } catch (e) {
    const msg = (e as Error)?.message || 'Failed to submit request';
    if (msg.includes('23505')) return { ok: false as const, error: 'DUP' };

    // Agar deployed backend par naya service_code abhi seed nahi hua hai (500 FK error)
    if (/internal server error|23503|foreign key/i.test(msg)) {
      try {
        const remote = await backendPublicFetch<{ items: Service[] }>('/api/services');
        const fallbackCode = remote.items?.find((s) => s.code === 'bid_filing')?.code ?? remote.items?.[0]?.code;
        if (fallbackCode && fallbackCode !== p.service_code) {
          const svcLabel = CATALOG_SERVICES.find((c) => c.code === p.service_code)?.name_en ?? p.service_code;
          const taggedNote = cleanNote ? `[${svcLabel}] ${cleanNote}` : `[${svcLabel}]`;
          const retry = await backendFetch<{ item: { id: string } }>('/api/service-requests', {
            method: 'POST',
            body: JSON.stringify({
              service_code: fallbackCode,
              business_id: p.business_id,
              tender_id: p.tender_id ?? null,
              customer_note: taggedNote,
            }),
          });
          return { ok: true as const, id: retry.item.id };
        }
      } catch {
        // fall through to original error
      }
    }

    return { ok: false as const, error: msg };
  }
}
