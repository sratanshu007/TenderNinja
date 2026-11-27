import { supabaseServer } from './supabase-server';
import type { Row } from './format';

export interface PublicSettings {
  gst_percent: number;
  support_whatsapp: string;
  web_base_url: string;
  company: { name: string; address: string; email: string; phone: string };
}

const DEFAULTS: PublicSettings = {
  gst_percent: 18,
  support_whatsapp: process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || process.env.SUPPORT_WHATSAPP || '919250119045',
  web_base_url: process.env.NEXT_PUBLIC_WEB_BASE_URL || process.env.WEB_BASE_URL || 'https://tenderninja.in',
  company: {
    name: process.env.NEXT_PUBLIC_COMPANY_NAME || 'Deific Enterprises (Deific Digital)',
    address: process.env.NEXT_PUBLIC_COMPANY_ADDRESS || '8th floor, STPI, UPSID Complex, Kanpur, UP-208024',
    email: process.env.NEXT_PUBLIC_COMPANY_EMAIL || 'hello@deificdigital.com',
    phone: process.env.NEXT_PUBLIC_COMPANY_PHONE || '+91 9250119045',
  },
};

export async function publicSettings(): Promise<PublicSettings> {
  try {
    const sb = await supabaseServer();
    const { data } = await sb.from('app_settings').select('key,value');
    const out: Row = { ...DEFAULTS };
    for (const r of data ?? []) out[r.key] = r.value;
    return out as PublicSettings;
  } catch {
    return DEFAULTS;
  }
}

export async function publicPlans(): Promise<Row[]> {
  try {
    const sb = await supabaseServer();
    const { data } = await sb.from('plans')
      .select('code,tier,name_hi,name_en,price_inr,billing,client_limit,keyword_limit,feat_summary,feat_score,feat_corrigendum,features_hi,features_en,sort')
      .eq('active', true).order('sort');
    return (data ?? []) as Row[];
  } catch {
    return [];
  }
}

export const withGst = (price: number, gst: number) => Math.round(price * (1 + gst / 100));
