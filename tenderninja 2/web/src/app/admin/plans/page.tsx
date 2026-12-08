'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { backendRequest } from '@/lib/backend-api';
import { inr } from '@/lib/format';

interface Plan {
  code: string;
  tier: string;
  name_hi: string;
  name_en: string;
  price_inr: number;
  billing: 'monthly' | 'yearly';
  client_limit: number;
  keyword_limit: number;
  feat_summary: boolean;
  feat_score: boolean;
  feat_corrigendum: boolean;
  active: boolean;
  sort: number;
}

export default function PlansAdminPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const [form, setForm] = useState({
    code: '',
    tier: 'pro',
    name_en: '',
    name_hi: '',
    price_inr: '999',
    billing: 'monthly' as 'monthly' | 'yearly',
    client_limit: '1',
    keyword_limit: '15',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await backendRequest<{ items: Plan[] }>('/api/admin/plans');
      setPlans(res.items ?? []);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const savePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    try {
      await backendRequest('/api/admin/plans', {
        method: 'POST',
        body: JSON.stringify({
          code: form.code.trim(),
          tier: form.tier.trim(),
          name_en: form.name_en.trim(),
          name_hi: form.name_hi.trim() || form.name_en.trim(),
          price_inr: Number(form.price_inr) || 0,
          billing: form.billing,
          client_limit: Number(form.client_limit) || 1,
          keyword_limit: Number(form.keyword_limit) || 5,
          feat_summary: true,
          feat_score: true,
          feat_corrigendum: true,
          active: true,
          sort: plans.length + 1,
        }),
      });
      setMsg('Plan saved!');
      setForm({ code: '', tier: 'pro', name_en: '', name_hi: '', price_inr: '999', billing: 'monthly', client_limit: '1', keyword_limit: '15' });
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div>
        <h1>Plans & Billing ({plans.length})</h1>
        <div className="sub">Subscription plans, pricing (₹), aur client/keyword limits manage karein</div>
      </div>

      <div className="grid">
        {plans.map((p) => (
          <div key={p.code} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="badge saffron">{p.tier.toUpperCase()}</span>
              <span className="mono sub">{p.code}</span>
            </div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>{p.name_en}</div>
            <div className="sub">{p.name_hi}</div>
            <div style={{ fontSize: 24, fontWeight: 900, marginTop: 4 }}>
              {inr(p.price_inr)} <span className="sub" style={{ fontSize: 13 }}>/ {p.billing}</span>
            </div>
            <div className="sub">
              Clients: <b>{p.client_limit}</b> · Keywords: <b>{p.keyword_limit}</b>
            </div>
            <div className="sub" style={{ fontSize: 12 }}>
              {p.feat_summary ? '✓ AI Summary ' : ''}
              {p.feat_score ? '✓ Match Score ' : ''}
              {p.feat_corrigendum ? '✓ Corrigendum' : ''}
            </div>
            <div className="row" style={{ marginTop: 6 }}>
              <button
                type="button"
                onClick={() => {
                  setForm({
                    code: p.code,
                    tier: p.tier,
                    name_en: p.name_en,
                    name_hi: p.name_hi,
                    price_inr: String(p.price_inr),
                    billing: p.billing,
                    client_limit: String(p.client_limit),
                    keyword_limit: String(p.keyword_limit),
                  });
                  setMsg(`Editing ${p.code}...`);
                }}
              >
                Edit Plan
              </button>
            </div>
          </div>
        ))}
      </div>

      <form className="card" onSubmit={savePlan} style={{ maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2>Add / Update Plan</h2>
        <div className="row">
          <input placeholder="Code (e.g. msme_pro_m)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required style={{ flex: 1 }} />
          <input placeholder="Tier (basic/pro/consultant)" value={form.tier} onChange={(e) => setForm({ ...form, tier: e.target.value })} required style={{ flex: 1 }} />
        </div>
        <div className="row">
          <input placeholder="Name (English)" value={form.name_en} onChange={(e) => setForm({ ...form, name_en: e.target.value })} required style={{ flex: 1 }} />
          <input placeholder="Name (Hindi)" value={form.name_hi} onChange={(e) => setForm({ ...form, name_hi: e.target.value })} style={{ flex: 1 }} />
        </div>
        <div className="row">
          <input type="number" placeholder="Price ₹" value={form.price_inr} onChange={(e) => setForm({ ...form, price_inr: e.target.value })} required style={{ flex: 1 }} />
          <select value={form.billing} onChange={(e) => setForm({ ...form, billing: e.target.value as 'monthly' | 'yearly' })}>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
          </select>
          <input type="number" placeholder="Clients" value={form.client_limit} onChange={(e) => setForm({ ...form, client_limit: e.target.value })} required style={{ width: 100 }} />
          <input type="number" placeholder="Keywords" value={form.keyword_limit} onChange={(e) => setForm({ ...form, keyword_limit: e.target.value })} required style={{ width: 110 }} />
        </div>
        {msg ? <div className="sub" style={{ fontWeight: 600 }}>{msg}</div> : null}
        <div>
          <button className="saffron" disabled={saving || loading}>{saving ? 'Saving...' : 'Save Plan'}</button>
        </div>
      </form>
    </>
  );
}
