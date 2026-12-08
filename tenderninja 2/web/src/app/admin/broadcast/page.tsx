'use client';
import { useState } from 'react';
import { backendRequest } from '@/lib/backend-api';

export default function BroadcastPage() {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [target, setTarget] = useState<'all' | 'msme' | 'consultant'>('all');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      const res = await backendRequest<{ ok: boolean; recipients: number; sent?: number }>(
        '/api/admin/broadcast',
        { method: 'POST', body: JSON.stringify({ title, body, target }) },
      );
      setMsg(`Delivered to ${res.sent ?? 0} device(s) across ${res.recipients} user(s)`);
      setTitle('');
      setBody('');
    } catch (e) {
      setMsg((e as Error).message || 'Failed to send broadcast');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div>
        <h1>Push Broadcast</h1>
        <div className="sub">Sabhi app users ko push notification bhejein</div>
      </div>
      <form
        className="card"
        onSubmit={send}
        style={{ maxWidth: 560, display: 'flex', flexDirection: 'column', gap: 14 }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label className="sub" style={{ fontWeight: 600 }}>Target Audience</label>
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value as 'all' | 'msme' | 'consultant')}
            style={{ width: '100%' }}
          >
            <option value="all">All users</option>
            <option value="msme">MSME only</option>
            <option value="consultant">Consultants only</option>
          </select>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label className="sub" style={{ fontWeight: 600 }}>Notification Title</label>
          <input
            placeholder="e.g. Naye GeM Tenders Live Hain"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            style={{ width: '100%' }}
            required
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label className="sub" style={{ fontWeight: 600 }}>Message</label>
          <textarea
            placeholder="Apna broadcast message likhein..."
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={4}
            style={{ width: '100%', resize: 'vertical' }}
            required
          />
        </div>

        {msg ? <div className="sub" style={{ fontWeight: 600 }}>{msg}</div> : null}

        <div>
          <button className="saffron" disabled={busy} style={{ padding: '10px 20px' }}>
            {busy ? 'Sending...' : 'Send Broadcast'}
          </button>
        </div>
      </form>
    </>
  );
}
