'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/supabase-server';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const numOrNull = (f: FormData, k: string) => {
  const v = str(f, k);
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

async function admin() {
  const a = await requireAdmin();
  if (!a.admin) throw new Error('Sirf admin');
  return a.sb;
}

export async function setSubscription(f: FormData) {
  const sb = await admin();
  const id = str(f, 'profile_id');
  const { error } = await sb.rpc('admin_set_subscription', {
    p: id, p_tier: str(f, 'tier'), p_days: Number(str(f, 'days') || 30), p_client_limit: Number(str(f, 'client_limit') || 1),
  });
  if (error) throw new Error(error.message);
  revalidatePath(`/admin/customers/${id}`);
}

export async function setRole(f: FormData) {
  const sb = await admin();
  const id = str(f, 'profile_id');
  const { error } = await sb.from('profiles').update({ role: str(f, 'role') }).eq('id', id);
  if (error) throw new Error(error.message);
  revalidatePath(`/admin/customers/${id}`);
}

export async function updateServiceRequest(f: FormData) {
  const sb = await admin();
  const { error } = await sb.from('service_requests').update({
    status: str(f, 'status'), assigned_to: str(f, 'assigned_to') || null,
    quoted_inr: numOrNull(f, 'quoted_inr'), admin_note: str(f, 'admin_note') || null,
  }).eq('id', str(f, 'id'));
  if (error) throw new Error(error.message);
  revalidatePath('/admin/services-requests');
}

export async function updateSupportRequest(f: FormData) {
  const sb = await admin();
  const { error } = await sb.from('support_requests').update({
    status: str(f, 'status'),
    admin_note: str(f, 'admin_note') || null,
  }).eq('id', str(f, 'id'));
  if (error) throw new Error(error.message);
  revalidatePath('/admin/support');
}

export async function updateService(f: FormData) {
  const sb = await admin();
  const { error } = await sb.from('services').update({
    name_hi: str(f, 'name_hi'), name_en: str(f, 'name_en'),
    desc_hi: str(f, 'desc_hi') || null, desc_en: str(f, 'desc_en') || null,
    price_min: numOrNull(f, 'price_min'), price_max: numOrNull(f, 'price_max'),
    unit_hi: str(f, 'unit_hi') || null, unit_en: str(f, 'unit_en') || null,
    sort: Number(str(f, 'sort') || 0), active: f.get('active') === 'on', needs_tender: f.get('needs_tender') === 'on',
  }).eq('code', str(f, 'code'));
  if (error) throw new Error(error.message);
  revalidatePath('/admin/services');
}

export async function createService(f: FormData) {
  const sb = await admin();
  const code = str(f, 'code').toLowerCase().replace(/[^a-z0-9_]/g, '_');
  const { error } = await sb.from('services').insert({
    code, name_hi: str(f, 'name_hi'), name_en: str(f, 'name_en'),
    price_min: numOrNull(f, 'price_min'), price_max: numOrNull(f, 'price_max'),
    needs_tender: f.get('needs_tender') === 'on', sort: 50, active: true,
  });
  if (error) throw new Error(error.message);
  revalidatePath('/admin/services');
}

export async function addManualTender(f: FormData) {
  const sb = await admin();
  const end = str(f, 'end_date');
  const lakh = numOrNull(f, 'est_value_lakh');
  const { error } = await sb.from('tenders').insert({
    source: 'MANUAL',
    external_id: str(f, 'external_id') || `M-${Date.now()}`,
    title: str(f, 'title'),
    organisation: str(f, 'organisation') || null,
    location: str(f, 'location') || null,
    end_date: end ? new Date(end + 'T17:00:00+05:30').toISOString() : null,
    est_value: lakh != null ? lakh * 1e5 : null,
    emd: numOrNull(f, 'emd'),
    turnover_req_lakh: numOrNull(f, 'turnover_req_lakh'),
    experience_req_years: numOrNull(f, 'experience_req_years'),
    link: str(f, 'link') || null,
    summary_hi: str(f, 'summary_hi') || null,
    summary_en: str(f, 'summary_en') || null,
    keywords_hit: str(f, 'keywords').split(',').map((k) => k.trim().toLowerCase()).filter(Boolean),
  });
  if (error) throw new Error(error.message);
  revalidatePath('/admin/tenders');
  redirect('/admin/tenders');
}

const lines = (f: FormData, k: string) => str(f, k).split('\n').map((x) => x.trim()).filter(Boolean);

export async function updatePlan(f: FormData) {
  const sb = await admin();
  const { error } = await sb.from('plans').update({
    name_hi: str(f, 'name_hi'),
    name_en: str(f, 'name_en'),
    price_inr: Number(str(f, 'price_inr')),
    razorpay_plan_id: str(f, 'razorpay_plan_id') || null,
    client_limit: Number(str(f, 'client_limit') || 1),
    keyword_limit: Number(str(f, 'keyword_limit') || 5),
    feat_summary: f.get('feat_summary') === 'on',
    feat_score: f.get('feat_score') === 'on',
    feat_corrigendum: f.get('feat_corrigendum') === 'on',
    features_hi: lines(f, 'features_hi'),
    features_en: lines(f, 'features_en'),
    sort: Number(str(f, 'sort') || 0),
    active: f.get('active') === 'on',
  }).eq('code', str(f, 'code'));
  if (error) throw new Error(error.message);
  revalidatePath('/admin/plans');
}

export async function createPlan(f: FormData) {
  const sb = await admin();
  const code = str(f, 'code').toLowerCase().replace(/[^a-z0-9_]/g, '_');
  const { error } = await sb.from('plans').insert({
    code, tier: str(f, 'tier'), name_hi: str(f, 'name_hi') || str(f, 'name_en'), name_en: str(f, 'name_en'),
    price_inr: Number(str(f, 'price_inr')), billing: str(f, 'billing'),
    client_limit: Number(str(f, 'client_limit') || 1), keyword_limit: Number(str(f, 'keyword_limit') || 5),
    feat_summary: f.get('feat_summary') === 'on', feat_score: f.get('feat_score') === 'on', feat_corrigendum: f.get('feat_corrigendum') === 'on',
    sort: Number(str(f, 'sort') || 10), active: true,
  });
  if (error) throw new Error(error.message);
  revalidatePath('/admin/plans');
}

export async function updateSetting(f: FormData) {
  const sb = await admin();
  const key = str(f, 'key');
  const raw = str(f, 'value');
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    value = raw; // plain text → string
  }
  const { error } = await sb.from('app_settings').update({ value, updated_at: new Date().toISOString() }).eq('key', key);
  if (error) throw new Error(error.message);
  revalidatePath('/admin/settings');
}

export async function toggleBusiness(f: FormData) {
  const sb = await admin();
  const id = str(f, 'id');
  const { error } = await sb.from('businesses').update({ active: str(f, 'active') === 'true' }).eq('id', id);
  if (error) throw new Error(error.message);
  revalidatePath(`/admin/customers/${str(f, 'profile_id')}`);
}
