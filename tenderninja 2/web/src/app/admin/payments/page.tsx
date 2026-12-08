import { redirect } from 'next/navigation';
import { adminBackendFetch, getBackendAdminSession } from '@/lib/admin-backend';
import { dt, inr, type Row } from '@/lib/format';

export default async function PaymentsPage() {
  const session = await getBackendAdminSession();
  if (!session?.admin) redirect('/login');

  const data = await adminBackendFetch<{ subscriptions: Row[]; webhook_events: Row[] }>(
    '/api/admin/payments',
    session.token,
  );
  const subs = data.subscriptions ?? [];
  const events = data.webhook_events ?? [];

  return (
    <>
      <div>
        <h1>Payments & Subscriptions</h1>
        <div className="sub">Trials, active plans, Razorpay subscriptions & webhooks</div>
      </div>

      <div className="card">
        <h2>Subscriptions ({subs.length})</h2>
        <table>
          <thead>
            <tr>
              <th>Created</th>
              <th>User</th>
              <th>Tier / Plan</th>
              <th>Price</th>
              <th>Status</th>
              <th>Period End</th>
              <th>Razorpay ID</th>
            </tr>
          </thead>
          <tbody>
            {subs.map((s) => (
              <tr key={s.id}>
                <td>{dt(s.created_at, true)}</td>
                <td>{s.user_phone || s.user_name || '—'}</td>
                <td>{s.plan_name || s.plan_code || s.tier}</td>
                <td>{s.price_inr ? inr(s.price_inr) : 'Trial'}</td>
                <td><span className="badge saffron">{s.status}</span></td>
                <td>{dt(s.current_period_end, true)}</td>
                <td className="mono">{s.razorpay_subscription_id || '—'}</td>
              </tr>
            ))}
            {!subs.length ? <tr><td colSpan={7} className="sub">Koi subscription nahi</td></tr> : null}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Recent Razorpay Webhooks ({events.length})</h2>
        <table>
          <thead>
            <tr><th>Event ID</th><th>Source</th><th>Processed</th></tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.event_id}>
                <td className="mono">{e.event_id}</td>
                <td>{e.source}</td>
                <td>{dt(e.processed_at, true)}</td>
              </tr>
            ))}
            {!events.length ? <tr><td colSpan={3} className="sub">Koi webhook event nahi</td></tr> : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
