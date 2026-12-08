'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { backendRequest } from '@/lib/backend-api';
import { dt } from '@/lib/format';

interface AdminTicket {
  id: string;
  ticket_number: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  phone?: string | null;
  created_at: string;
}

interface AdminConversation {
  id: string;
  subject: string;
  status: string;
  language: string;
  phone?: string | null;
  full_name?: string | null;
  message_count?: string | number;
  last_message?: string | null;
  updated_at: string;
}

interface ChatMessage {
  id: string;
  sender_type: string;
  message: string;
  created_at: string;
}

export default function AdminSupportPage() {
  const [tickets, setTickets] = useState<AdminTicket[]>([]);
  const [conversations, setConversations] = useState<AdminConversation[]>([]);
  const [analytics, setAnalytics] = useState<Record<string, number> | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [replyText, setReplyText] = useState('');
  const [selectedTicket, setSelectedTicket] = useState<AdminTicket | null>(null);
  const [activeConv, setActiveConv] = useState<AdminConversation | null>(null);
  const [convMessages, setConvMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
      const [tRes, cRes, aRes] = await Promise.all([
        backendRequest<{ items: AdminTicket[] }>(`/api/admin/support/tickets${qs}`),
        backendRequest<{ items: AdminConversation[] }>('/api/admin/support/conversations'),
        backendRequest<Record<string, number>>('/api/admin/support/analytics'),
      ]);
      setTickets(tRes.items ?? []);
      setConversations(cRes.items ?? []);
      setAnalytics(aRes);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const openChat = async (conv: AdminConversation) => {
    setError(null);
    try {
      const res = await backendRequest<{ messages: ChatMessage[] }>(
        `/api/admin/support/conversations/${encodeURIComponent(conv.id)}`,
      );
      setActiveConv(conv);
      setConvMessages(res.messages ?? []);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const sendReply = async (id: string) => {
    if (!replyText.trim()) return;
    setError(null);
    try {
      await backendRequest(`/api/admin/support/tickets/${encodeURIComponent(id)}/reply`, {
        method: 'POST',
        body: JSON.stringify({ message: replyText.trim(), status: 'waiting_for_user' }),
      });
      setReplyText('');
      setSelectedTicket(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const resolveTicket = async (id: string) => {
    setError(null);
    try {
      await backendRequest(`/api/admin/support/tickets/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'resolved', resolution: 'Resolved by Admin' }),
      });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const a = analytics ?? {};
  const cards: [string, string | number][] = [
    ['Total AI Chats', a.conversations_total ?? 0],
    ['Human Escalations', a.human_escalations ?? 0],
    ['AI Replies Sent', a.ai_messages_total ?? 0],
    ['Open Tickets', a.tickets_open ?? 0],
    ['Resolved Tickets', a.tickets_resolved ?? 0],
    ['PDF Issues', a.pdf_parsing_complaints ?? 0],
    ['Payment Issues', a.payment_issues ?? 0],
    ['👍 / 👎 Feedback', `${a.feedback_positive ?? 0} / ${a.feedback_negative ?? 0}`],
  ];

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1>Help & Support</h1>
          <div className="sub">AI Chatbot chats, analytics aur customer support tickets</div>
        </div>
        <div className="row">
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All ticket statuses</option>
            <option value="open">Open</option>
            <option value="escalated">Escalated</option>
            <option value="in_progress">In Progress</option>
            <option value="waiting_for_user">Waiting for User</option>
            <option value="resolved">Resolved</option>
          </select>
          <button type="button" onClick={load} disabled={loading}>
            {loading ? 'Loading...' : 'Refresh'}
          </button>
        </div>
      </div>

      {error ? <div className="err">{error}</div> : null}

      <div className="grid">
        {cards.map(([label, val]) => (
          <div key={label} className="card stat">
            <div className="l">{label}</div>
            <div className="n">{val}</div>
          </div>
        ))}
      </div>

      {activeConv ? (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 18px',
              background: '#0f2447',
              color: '#fff',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: '50%',
                  background: '#f59e0b',
                  color: '#0f2447',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                }}
              >
                {(activeConv.full_name || activeConv.phone || 'U').slice(-2).toUpperCase()}
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>
                  {activeConv.phone || activeConv.full_name || 'User'}
                </div>
                <div style={{ fontSize: 12, opacity: 0.85 }}>
                  {activeConv.subject} · {activeConv.language.toUpperCase()}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveConv(null)}
              style={{
                background: 'rgba(255,255,255,0.14)',
                color: '#fff',
                border: '1px solid rgba(255,255,255,0.25)',
                padding: '6px 12px',
                borderRadius: 8,
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              ✕ Close
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              padding: 18,
              background: '#f1f5f9',
              maxHeight: 460,
              overflowY: 'auto',
            }}
          >
            {convMessages.map((m) => {
              const isUser = m.sender_type === 'user';
              return (
                <div
                  key={m.id}
                  style={{
                    alignSelf: isUser ? 'flex-end' : 'flex-start',
                    maxWidth: '75%',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: isUser ? 'flex-end' : 'flex-start',
                  }}
                >
                  <div
                    style={{
                      padding: '10px 14px',
                      borderRadius: isUser ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                      background: isUser ? '#0f2447' : '#ffffff',
                      color: isUser ? '#ffffff' : '#0f172a',
                      border: isUser ? 'none' : '1px solid #e2e8f0',
                      boxShadow: '0 1px 2px rgba(15, 23, 42, 0.06)',
                      whiteSpace: 'pre-wrap',
                      lineHeight: 1.5,
                      fontSize: 14,
                    }}
                  >
                    {!isUser ? (
                      <div
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          color: m.sender_type === 'admin' ? '#b45309' : '#2563eb',
                          marginBottom: 4,
                        }}
                      >
                        {m.sender_type === 'admin' ? 'Admin' : 'TenderNinja AI'}
                      </div>
                    ) : null}
                    {m.message}
                  </div>
                  <div style={{ fontSize: 11, color: '#64748b', marginTop: 4, paddingInline: 4 }}>
                    {dt(m.created_at, true)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {selectedTicket ? (
        <div className="card">
          <h2>Reply to {selectedTicket.ticket_number || selectedTicket.id}</h2>
          <div className="sub">{selectedTicket.subject}</div>
          <div className="row" style={{ marginTop: 8 }}>
            <input
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Customer ko reply likhein..."
              style={{ flex: 1 }}
            />
            <button type="button" className="saffron" onClick={() => sendReply(selectedTicket.id)}>
              Send Reply
            </button>
            <button type="button" className="ghost" onClick={() => setSelectedTicket(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <div className="card">
        <h2>AI Support Chats ({conversations.length})</h2>
        <table>
          <thead>
            <tr>
              <th>Updated</th>
              <th>User</th>
              <th>Subject</th>
              <th>Lang</th>
              <th>Messages</th>
              <th>Last Message</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {conversations.map((c) => (
              <tr key={c.id}>
                <td>{dt(c.updated_at, true)}</td>
                <td className="mono">{c.phone || c.full_name || '—'}</td>
                <td><b>{c.subject}</b></td>
                <td><span className="badge">{c.language}</span></td>
                <td>{c.message_count ?? 0}</td>
                <td>{(c.last_message || '').slice(0, 90)}{(c.last_message || '').length > 90 ? '…' : ''}</td>
                <td>
                  <button type="button" onClick={() => openChat(c)}>View Chat</button>
                </td>
              </tr>
            ))}
            {!conversations.length ? (
              <tr><td colSpan={7} className="sub">{loading ? 'Loading...' : 'Abhi koi chat nahi hai'}</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Support Tickets ({tickets.length})</h2>
        <table>
          <thead>
            <tr>
              <th>Ticket #</th>
              <th>Date</th>
              <th>User</th>
              <th>Subject</th>
              <th>Category</th>
              <th>Priority</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {tickets.map((t) => (
              <tr key={t.id}>
                <td className="mono">{t.ticket_number || t.id}</td>
                <td>{dt(t.created_at, true)}</td>
                <td className="mono">{t.phone || '—'}</td>
                <td><b>{t.subject}</b></td>
                <td>{t.category}</td>
                <td><span className="badge">{t.priority}</span></td>
                <td><span className={`badge ${t.status === 'escalated' || t.status === 'open' ? 'saffron' : ''}`}>{t.status}</span></td>
                <td>
                  <div className="row">
                    <button type="button" onClick={() => setSelectedTicket(t)}>Reply</button>
                    {t.status !== 'resolved' && t.status !== 'closed' ? (
                      <button type="button" className="ghost" onClick={() => resolveTicket(t.id)}>Resolve</button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
            {!tickets.length ? (
              <tr>
                <td colSpan={8} className="sub">
                  {loading ? 'Tickets load ho rahe hain...' : 'Abhi koi support ticket nahi hai'}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
