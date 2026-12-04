'use client';

import React, { useEffect, useState } from 'react';
import { backendRequest, getWebBackendToken } from '@/lib/backend-api';

interface Msg {
  id: string;
  sender_type: 'user' | 'ai' | 'admin' | 'system';
  message: string;
  metadata?: { should_offer_ticket?: boolean; used_fallback?: boolean };
}

const QUICK_ACTIONS = [
  'PDF Parse Problem',
  'Login / OTP Problem',
  'Payment Problem',
  'Tender Matching',
  'Subscription',
];

export default function SupportPage() {
  const [token, setToken] = useState('');
  useEffect(() => {
    const t = getWebBackendToken();
    if (t) setToken(t);
  }, []);
  const [convId, setConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ticketNo, setTicketNo] = useState<string | null>(null);

  const ensureConversation = async (authToken: string) => {
    if (convId) return convId;
    const res = await backendRequest<{ conversation: { id: string }; welcome_message: string }>(
      '/api/support/conversations',
      { method: 'POST', token: authToken, body: JSON.stringify({ subject: 'Web Support Chat' }) },
    );
    setConvId(res.conversation.id);
    setMessages([{ id: 'welcome', sender_type: 'ai', message: res.welcome_message }]);
    return res.conversation.id;
  };

  const send = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || busy) return;
    setError(null);
    setBusy(true);
    try {
      const authToken = token || (typeof window !== 'undefined' ? localStorage.getItem('tn_access_token') || '' : '');
      const cid = await ensureConversation(authToken);
      if (!textOverride) setInput('');
      setMessages((prev) => [...prev, { id: `u-${Date.now()}`, sender_type: 'user', message: text }]);
      const res = await backendRequest<{ ai_message: Msg }>(
        `/api/support/conversations/${encodeURIComponent(cid)}/messages`,
        { method: 'POST', token: authToken, body: JSON.stringify({ message: text }) },
      );
      setMessages((prev) => [...prev, res.ai_message]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const escalate = async () => {
    if (!convId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const authToken = token || (typeof window !== 'undefined' ? localStorage.getItem('tn_access_token') || '' : '');
      const res = await backendRequest<{ ticket: { ticket_number: string }; confirmation?: string }>(
        `/api/support/conversations/${encodeURIComponent(convId)}/escalate`,
        { method: 'POST', token: authToken, body: '{}' },
      );
      setTicketNo(res.ticket.ticket_number);
      if (res.confirmation) {
        setMessages((prev) => [...prev, { id: `sys-${Date.now()}`, sender_type: 'system', message: res.confirmation! }]);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main style={{ maxWidth: 760, margin: '32px auto', padding: 16 }}>
      <h1>TenderNinja AI Support Assistant</h1>
      <p>Ask in Hindi, Hinglish, or English. Escalate to human support anytime.</p>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {QUICK_ACTIONS.map((qa) => (
          <button key={qa} type="button" onClick={() => send(qa)} disabled={busy}>
            {qa}
          </button>
        ))}
        {convId ? (
          <button type="button" onClick={escalate} disabled={busy}>
            Talk to Human Support
          </button>
        ) : null}
      </div>

      {ticketNo ? <p><strong>Ticket ID:</strong> {ticketNo}</p> : null}
      {error ? <p style={{ color: 'crimson' }}>{error}</p> : null}

      <div style={{ border: '1px solid #ddd', borderRadius: 8, padding: 12, minHeight: 280, marginBottom: 12 }}>
        {messages.map((m) => (
          <div key={m.id} style={{ marginBottom: 10, textAlign: m.sender_type === 'user' ? 'right' : 'left' }}>
            <strong>{m.sender_type.toUpperCase()}:</strong>{' '}
            <span style={{ whiteSpace: 'pre-wrap' }}>{m.message}</span>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <input
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Bearer token (if not in localStorage)"
          style={{ width: 220, padding: 8 }}
        />
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Type your issue in Hindi / Hinglish / English..."
          style={{ flex: 1, padding: 8 }}
        />
        <button type="button" onClick={() => send()} disabled={busy || !input.trim()}>
          {busy ? 'Sending…' : 'Send'}
        </button>
      </div>
    </main>
  );
}
