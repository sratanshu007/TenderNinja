import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';

export function normalizeSupabaseUrl(raw: string): string {
  let str = (raw || '').trim().replace(/^["']|["']$/g, '');
  if (!str) return '';
  if (!str.startsWith('http://') && !str.startsWith('https://')) {
    str = 'https://' + str;
  }
  try {
    const u = new URL(str);
    const projectMatch = u.pathname.match(/\/project\/([a-z0-9_-]+)/i);
    if (projectMatch && (u.hostname.includes('supabase.com') || u.hostname.includes('supabase.co'))) {
      return `https://${projectMatch[1]}.supabase.co`;
    }
    if (u.hostname.endsWith('.supabase.co')) {
      return `https://${u.hostname}`;
    }
    return u.origin;
  } catch {
    return str.replace(/\/+$/, '');
  }
}

const rawUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const rawKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
const url = normalizeSupabaseUrl(rawUrl) || 'https://disabled.invalid';
const key = rawKey.trim().replace(/^["']|["']$/g, '') || 'disabled';

export const supabase = createClient(url, key, {
  auth: { storage: AsyncStorage, autoRefreshToken: Boolean(rawUrl && rawKey), persistSession: Boolean(rawUrl && rawKey), detectSessionInUrl: false },
});

// App foreground me ho tabhi token refresh (only if Supabase configured)
if (rawUrl && rawKey) {
  AppState.addEventListener('change', (s) => {
    if (s === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

export type Lang = 'hi' | 'en' | 'bn' | 'mr' | 'gu' | 'pa' | 'ta' | 'te' | 'kn' | 'ml' | 'or';
export type Role = 'msme' | 'consultant' | 'admin';

export interface Profile {
  id: string;
  role: Role;
  full_name: string | null;
  phone: string | null;
  language: Lang;
  onboarded: boolean;
  firm_name?: string | null;
  firm_email?: string | null;
  firm_phone?: string | null;
  firm_city?: string | null;
  firm_gstin?: string | null;
}

export interface Business {
  id: string;
  owner_id: string;
  user_id: string | null;
  name: string;
  whatsapp: string | null;
  keywords: string[];
  exclude_words: string[];
  sources: string[];
  max_value_lakh: number | null;
  turnover_lakh: number | null;
  experience_years: number | null;
  is_mse: boolean;
  is_startup: boolean;
  whatsapp_alerts: boolean;
  notes: string | null;
  active: boolean;
  // Detailed company profile
  legal_name?: string | null;
  firm_type?: string | null;
  gstin?: string | null;
  pan?: string | null;
  udyam?: string | null;
  cin?: string | null;
  gem_seller_id?: string | null;
  dpiit_number?: string | null;
  msme_category?: string | null;
  owner_category?: string | null;
  established_year?: number | null;
  employees?: number | null;
  contact_person?: string | null;
  designation?: string | null;
  email?: string | null;
  phone_alt?: string | null;
  address?: string | null;
  city?: string | null;
  district?: string | null;
  state?: string | null;
  pincode?: string | null;
  turnover_y1?: number | null;
  turnover_y2?: number | null;
  turnover_y3?: number | null;
  net_worth_lakh?: number | null;
  business_types?: string[];
  products?: string | null;
  certifications?: string[];
  past_orders?: PastOrder[];
  bank_name?: string | null;
  ifsc?: string | null;
  preferred_states?: string[];
  client_alerts?: boolean;
  report_token?: string;
}

export interface PastOrder { buyer: string; item: string; value_lakh: number | null; year: number | null }

export interface BusinessDocument {
  id: string;
  business_id: string;
  doc_type: string;
  doc_number: string | null;
  valid_till: string | null;
  file_path: string | null;
}

export interface Service {
  code: string;
  name_hi: string;
  name_en: string;
  desc_hi: string | null;
  desc_en: string | null;
  price_min: number | null;
  price_max: number | null;
  unit_hi: string | null;
  unit_en: string | null;
  icon: string;
  needs_tender: boolean;
  sort: number;
}

export interface ServiceRequest {
  id: string;
  service_code: string;
  business_id: string;
  tender_id: string | null;
  status: 'new' | 'contacted' | 'in_progress' | 'done' | 'cancelled';
  quoted_inr: number | null;
  customer_note: string | null;
  created_at: string;
}

export interface ClientOverview {
  business_id: string;
  name: string;
  city: string | null;
  whatsapp: string | null;
  client_alerts: boolean;
  new_today: number;
  open_total: number;
  closing_3d: number;
  interested: number;
  applied: number;
  won: number;
  docs_expiring: number;
  completeness: number;
}

export interface Subscription {
  id: string;
  tier: 'trial' | 'basic' | 'pro' | 'consultant' | 'consultant_plus';
  status: string;
  current_period_end: string;
  client_limit: number;
  plan_code: string | null;
}

export interface Features {
  active: boolean;
  tier: Subscription['tier'] | null;
  status?: string;
  plan_code?: string | null;
  ends_at?: string;
  client_limit?: number;
  keyword_limit?: number;
  /** Free trial only: one-keyword swaps still available (null/undefined on paid plans) */
  keyword_changes_left?: number | null;
  summary?: boolean;
  score?: boolean;
  corrigendum?: boolean;
  autopay?: boolean;
  autopay_status?: string | null;
  autopay_plan?: string | null;
  cancel_at_period_end?: boolean;
}

export interface AppSettings {
  web_base_url: string;
  min_app_version: string;
  maintenance_message: string | null;
}

export interface Tender {
  id: string;
  source: 'GEM' | 'UP' | 'CPPP' | 'MANUAL';
  external_id: string;
  title: string;
  ministry: string | null;
  department: string | null;
  organisation: string | null;
  location: string | null;
  quantity: string | null;
  end_date: string | null;
  prev_end_date: string | null;
  corrigendum_at: string | null;
  est_value: number | null;
  emd: number | null;
  turnover_req_lakh: number | null;
  experience_req_years: number | null;
  mse_exemption: boolean | null;
  startup_exemption: boolean | null;
  mse_preference: boolean | null;
  link: string | null;
  summary_hi: string | null;
  summary_en: string | null;
  documents: string[] | null;
  parent_bid_id?: string | null;
  parent_bid_number?: string | null;
  from_parent_bid?: boolean | null;
  source_pdf_url?: string | null;
  past_performance_pct?: number | null;
  bid_offer_validity_days?: number | null;
  ra_qualification_rule?: string | null;
  extraction_meta?: Record<string, unknown> | null;
}

export interface Match {
  id: string;
  business_id: string;
  verdict: 'eligible' | 'maybe' | 'not_eligible';
  score: number | null;
  reason_hi: string | null;
  reason_en: string | null;
  status: 'new' | 'interested' | 'applied' | 'skipped' | 'won' | 'lost';
  feedback: -1 | 0 | 1;
  note?: string | null;
  created_at: string;
  tenders: Tender;
}

export interface Plan {
  code: string;
  tier: string;
  name_hi: string;
  name_en: string;
  price_inr: number;
  billing: 'monthly' | 'yearly';
  client_limit: number;
  features_hi: string[];
  features_en: string[];
  sort: number;
}

/** Edge function error ka asli message nikaalo */
export async function fnError(e: unknown): Promise<string> {
  const ctx = (e as { context?: Response })?.context;
  if (ctx && typeof ctx.json === 'function') {
    try {
      const j = await ctx.json();
      return j?.error ?? j?.message ?? String(e);
    } catch {
      /* ignore */
    }
  }
  return (e as Error)?.message ?? String(e);
}
