'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { backendRequest } from '@/lib/backend-api';
import { inr } from '@/lib/format';

interface ServiceItem {
  code: string;
  name_en: string;
  name_hi: string;
  price_min: number | null;
  price_max: number | null;
  active: boolean;
}

export default function ServicesAdminPage() {
  const [rows, setRows] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ServiceItem | null>(null);
  const [form, setForm] = useState({
    code: '',
    name_en: '',
    name_hi: '',
    price_min: '',
    price_max: '',
    active: true,
  });
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await backendRequest<{ items: ServiceItem[] }>('/api/admin/services');
      setRows(res.items ?? []);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const startEdit = (s: ServiceItem) => {
    setEditing(s);
    setForm({
      code: s.code,
      name_en: s.name_en,
      name_hi: s.name_hi,
      price_min: s.price_min != null ? String(s.price_min) : '',
      price_max: s.price_max != null ? String(s.price_max) : '',
      active: s.active,
    });
    setMsg('');
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    try {
      const payload = {
        name_en: form.name_en.trim(),
        name_hi: form.name_hi.trim() || form.name_en.trim(),
        price_min: form.price_min.trim() ? Number(form.price_min) : null,
        price_max: form.price_max.trim() ? Number(form.price_max) : null,
        active: form.active,
      };
      if (editing) {
        await backendRequest(`/api/admin/services/${encodeURIComponent(editing.code)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await backendRequest('/api/admin/services', {
          method: 'POST',
          body: JSON.stringify({ code: form.code.trim(), ...payload }),
        });
      }
      setEditing(null);
      setForm({ code: '', name_en: '', name_hi: '', price_min: '', price_max: '', active: true });
      setMsg('Service updated! App mein naya price turant dikhega.');
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const toggleActive = async (s: ServiceItem) => {
    await backendRequest(`/api/admin/services/${encodeURIComponent(s.code)}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !s.active }),
    });
    await load();
  };

  return (
    <>
      <div>
        <h1>Services & Prices ({rows.length})</h1>
        <div className="sub">Yahan se prices aur services update karein — app mein seedha update dikhega</div>
      </div>

      {msg ? <div className="sub" style={{ fontWeight: 600 }}>{msg}</div> : null}

      <form className="card" onSubmit={saveEdit} style={{ maxWidth: 680, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2>{editing ? `Edit Service: ${editing.code}` : 'Add New Service'}</h2>
        <div className="row">
          {!editing ? (
            <input
              placeholder="Code (e.g. gem_audit)"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              required
              style={{ flex: 1 }}
            />
          ) : null}
          <input
            placeholder="Name (English)"
            value={form.name_en}
            onChange={(e) => setForm({ ...form, name_en: e.target.value })}
            required
            style={{ flex: 1 }}
          />
          <input
            placeholder="Name (Hindi)"
            value={form.name_hi}
            onChange={(e) => setForm({ ...form, name_hi: e.target.value })}
            style={{ flex: 1 }}
          />
        </div>
        <div className="row" style={{ alignItems: 'center' }}>
          <input
            type="number"
            placeholder="Min Price ₹"
            value={form.price_min}
            onChange={(e) => setForm({ ...form, price_min: e.target.value })}
            style={{ flex: 1 }}
          />
          <input
            type="number"
            placeholder="Max Price ₹"
            value={form.price_max}
            onChange={(e) => setForm({ ...form, price_max: e.target.value })}
            style={{ flex: 1 }}
          />
          <label className="row" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
            />
            Active in App
          </label>
        </div>
        <div className="row">
          <button type="submit" className="saffron">{editing ? 'Update Price & Save' : 'Add Service'}</button>
          {editing ? (
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setEditing(null);
                setForm({ code: '', name_en: '', name_hi: '', price_min: '', price_max: '', active: true });
              }}
            >
              Cancel
            </button>
          ) : null}
        </div>
      </form>

      <table>
        <thead>
          <tr><th>Code</th><th>Name (EN)</th><th>Name (HI)</th><th>Price</th><th>Status</th><th>Action</th></tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.code}>
              <td className="mono">{s.code}</td>
              <td><b>{s.name_en}</b></td>
              <td>{s.name_hi}</td>
              <td>
                {s.price_min != null
                  ? s.price_max && s.price_max !== s.price_min
                    ? `${inr(s.price_min)}–${inr(s.price_max)}`
                    : inr(s.price_min)
                  : '—'}
              </td>
              <td>
                <button type="button" className="ghost" onClick={() => toggleActive(s)}>
                  <span className={`badge ${s.active ? 'saffron' : ''}`}>{s.active ? 'Active' : 'Off'}</span>
                </button>
              </td>
              <td>
                <button type="button" onClick={() => startEdit(s)}>Edit Price</button>
              </td>
            </tr>
          ))}
          {!rows.length ? <tr><td colSpan={6} className="sub">{loading ? 'Loading...' : 'Koi service nahi'}</td></tr> : null}
        </tbody>
      </table>
    </>
  );
}
