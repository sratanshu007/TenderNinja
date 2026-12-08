import Link from 'next/link';
import { redirect } from 'next/navigation';
import { adminBackendFetch, getBackendAdminSession } from '@/lib/admin-backend';
import { dt, inr, type Row } from '@/lib/format';

export default async function Dashboard() {
  const session = await getBackendAdminSession();
  if (!session?.admin) redirect('/login');

  const data = await adminBackendFetch<{
    stats: Record<string, number>;
    service_requests: Row[];
    support_requests: Row[];
    recent_users: Row[];
    recent_subscriptions: Row[];
    run_logs: Row[];
  }>('/api/admin/overview', session.token);

  const s = data.stats ?? {};
  const cards: [string, string | number][] = [
    ['Users', s.users ?? 0],
    ['Consultants', s.consultants ?? 0],
    ['Trial (live)', s.trial ?? 0],
    ['Paid', s.paid ?? 0],
    ['MRR', inr(s.mrr ?? 0)],
    ['Tenders (24h)', s.tenders_today ?? 0],
    ['Matches (24h)', s.matches_today ?? 0],
    ['Alerts sent (24h)', s.alerts_today ?? 0],
    ['Service requests open', s.services_open ?? 0],
    ['Support tickets open', s.support_open ?? 0],
  ];

  return (
    <>
      <div><h1>Dashboard</h1><div className="sub">Mobile + Web live backend data</div></div>
      <div className="grid">
        {cards.map(([l, n]) => <div key={l} className="card stat"><div className="l">{l}</div><div className="n">{n}</div></div>)}
      </div>

      <div className="card">
        <h2>Recent User Logins · <Link href="/admin/customers">sab dekhein</Link></h2>
        <table>
          <thead><tr><th>Joined</th><th>Phone</th><th>Name</th><th>Role</th><th>Businesses</th><th>Onboarded</th></tr></thead>
          <tbody>
            {(data.recent_users ?? []).map((u) => (
              <tr key={u.id}>
                <td>{dt(u.created_at, true)}</td>
                <td className="mono">{u.phone}</td>
                <td>{u.full_name || '—'}</td>
                <td><span className="badge">{u.role}</span></td>
                <td>{u.businesses_count ?? 0}</td>
                <td>{u.onboarded ? 'Yes' : 'No'}</td>
              </tr>
            ))}
            {!data.recent_users?.length ? <tr><td colSpan={6} className="sub">Abhi koi user nahi</td></tr> : null}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Support Tickets · <Link href="/admin/support">sab dekhein</Link></h2>
        <table>
          <thead><tr><th>Ticket</th><th>User</th><th>Subject</th><th>Category</th><th>Priority</th><th>Status</th></tr></thead>
          <tbody>
            {(data.support_requests ?? []).map((t) => (
              <tr key={t.id}>
                <td className="mono">{t.ticket_number || t.id}</td>
                <td>{t.user_phone || t.user_name || '—'}</td>
                <td>{t.subject}</td>
                <td>{t.category}</td>
                <td>{t.priority}</td>
                <td><span className="badge saffron">{t.status}</span></td>
              </tr>
            ))}
            {!data.support_requests?.length ? <tr><td colSpan={6} className="sub">Koi support ticket nahi</td></tr> : null}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Service Requests · <Link href="/admin/services-requests">sab dekhein</Link></h2>
        <table>
          <thead><tr><th>Kab</th><th>Seva</th><th>Business</th><th>User</th><th>Tender</th><th>Status</th></tr></thead>
          <tbody>
            {(data.service_requests ?? []).map((l) => (
              <tr key={l.id}>
                <td>{dt(l.created_at, true)}</td>
                <td>{l.service_name || l.service_code}</td>
                <td>{l.business_name || '—'}</td>
                <td>{l.user_phone || '—'}</td>
                <td>{l.tender_title ?? '—'}</td>
                <td><span className="badge saffron">{l.status}</span></td>
              </tr>
            ))}
            {!data.service_requests?.length ? <tr><td colSpan={6} className="sub">Koi nayi request nahi</td></tr> : null}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Payments & Subscriptions · <Link href="/admin/payments">sab dekhein</Link></h2>
        <table>
          <thead><tr><th>Date</th><th>User</th><th>Tier</th><th>Plan</th><th>Status</th><th>Ends</th></tr></thead>
          <tbody>
            {(data.recent_subscriptions ?? []).map((sub) => (
              <tr key={sub.id}>
                <td>{dt(sub.created_at, true)}</td>
                <td>{sub.user_phone || sub.user_name || '—'}</td>
                <td>{sub.tier}</td>
                <td>{sub.plan_code || 'trial'}</td>
                <td><span className="badge">{sub.status}</span></td>
                <td>{dt(sub.current_period_end, true)}</td>
              </tr>
            ))}
            {!data.recent_subscriptions?.length ? <tr><td colSpan={6} className="sub">Koi subscription nahi</td></tr> : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
