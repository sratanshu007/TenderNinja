'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { backendRequest } from '@/lib/backend-api';

interface SettingItem {
  key: string;
  value: unknown;
}

const LABELS: Record<string, { title: string; desc: string }> = {
  company: { title: 'Company Profile', desc: 'Invoice aur footer par dikhne wali company details' },
  gst_percent: { title: 'GST %', desc: 'Subscription billing par lagne wala GST percentage' },
  maintenance_message: { title: 'Maintenance Banner', desc: 'Agar maintenance chal rahi ho to app par message dikhayein (null = off)' },
  min_app_version: { title: 'Minimum App Version', desc: 'Force update ke liye minimum mobile app version' },
  trial_days: { title: 'Free Trial Days', desc: 'Naye user ko milne wale free trial ke din' },
  trial_features: { title: 'Trial Features & Limits', desc: 'Trial users ke liye keyword limit aur AI features' },
  web_base_url: { title: 'Web Base URL', desc: 'Payment links aur share URLs ke liye main domain' },
};

export default function SettingsAdminPage() {
  const [items, setItems] = useState<SettingItem[]>([]);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await backendRequest<{ items: SettingItem[] }>('/api/admin/settings');
      setItems(res.items ?? []);
    } catch (e) {
      setMsg((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const startEdit = (item: SettingItem) => {
    setEditingKey(item.key);
    setEditValue(typeof item.value === 'string' ? item.value : JSON.stringify(item.value, null, 2));
    setMsg('');
  };

  const saveEdit = async () => {
    if (!editingKey) return;
    try {
      let parsed: unknown = editValue;
      try {
        parsed = JSON.parse(editValue);
      } catch {
        parsed = editValue.trim() === '' ? null : editValue;
      }
      await backendRequest('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ key: editingKey, value: parsed }),
      });
      setEditingKey(null);
      setMsg('Setting updated!');
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const formatVal = (v: unknown) => {
    if (v === null || v === undefined) return 'Off / Not set';
    if (typeof v === 'object') {
      return Object.entries(v as Record<string, unknown>)
        .map(([k, val]) => `${k}: ${String(val)}`)
        .join(' · ');
    }
    return String(v);
  };

  return (
    <>
      <div>
        <h1>App Settings</h1>
        <div className="sub">Remote app configuration, trial days, GST, aur maintenance mode</div>
      </div>

      {msg ? <div className="sub" style={{ fontWeight: 600 }}>{msg}</div> : null}

      {editingKey ? (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 640 }}>
          <h2>Edit: {LABELS[editingKey]?.title || editingKey}</h2>
          <textarea
            rows={4}
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            style={{ width: '100%', fontFamily: 'monospace' }}
          />
          <div className="row">
            <button type="button" className="saffron" onClick={saveEdit}>Save</button>
            <button type="button" className="ghost" onClick={() => setEditingKey(null)}>Cancel</button>
          </div>
        </div>
      ) : null}

      <table>
        <thead>
          <tr><th>Setting</th><th>Current Value</th><th>Action</th></tr>
        </thead>
        <tbody>
          {items.map((r) => {
            const meta = LABELS[r.key];
            return (
              <tr key={r.key}>
                <td>
                  <b>{meta?.title || r.key}</b>
                  <div className="sub" style={{ fontSize: 12 }}>{meta?.desc || r.key}</div>
                </td>
                <td>{formatVal(r.value)}</td>
                <td>
                  <button type="button" onClick={() => startEdit(r)}>Edit</button>
                </td>
              </tr>
            );
          })}
          {!items.length ? <tr><td colSpan={3} className="sub">Koi setting nahi</td></tr> : null}
        </tbody>
      </table>
    </>
  );
}
