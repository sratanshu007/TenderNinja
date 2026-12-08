import Link from 'next/link';
import { redirect } from 'next/navigation';
import { adminBackendFetch, getBackendAdminSession } from '@/lib/admin-backend';
import { dt, type Row } from '@/lib/format';

export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getBackendAdminSession();
  if (!session?.admin) redirect('/login');

  const { id } = await params;
  const data = await adminBackendFetch<{
    profile: Row;
    businesses: Row[];
    subscriptions: Row[];
  }>(`/api/admin/customers/${encodeURIComponent(id)}`, session.token);

  const p = data.profile;
  return (
    <>
      <div>
        <Link href="/admin/customers">← Back to Customers</Link>
        <h1>{p.full_name || p.phone || p.id}</h1>
        <div className="sub">Role: {p.role} · Phone: {p.phone || '—'} · Joined: {dt(p.created_at, true)}</div>
      </div>

      <div className="card">
        <h2>Businesses ({data.businesses.length})</h2>
        <table>
          <thead><tr><th>Name</th><th>City</th><th>GSTIN</th><th>Keywords</th></tr></thead>
          <tbody>
            {data.businesses.map((b) => (
              <tr key={b.id}>
                <td><b>{b.name}</b></td>
                <td>{b.city || '—'}</td>
                <td className="mono">{b.gstin || '—'}</td>
                <td>{Array.isArray(b.keywords) ? b.keywords.join(', ') : '—'}</td>
              </tr>
            ))}
            {!data.businesses.length ? <tr><td colSpan={4} className="sub">Koi business nahi</td></tr> : null}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Subscriptions ({data.subscriptions.length})</h2>
        <table>
          <thead><tr><th>Tier</th><th>Plan</th><th>Status</th><th>Ends</th></tr></thead>
          <tbody>
            {data.subscriptions.map((s) => (
              <tr key={s.id}>
                <td>{s.tier}</td>
                <td>{s.plan_code || 'trial'}</td>
                <td><span className="badge saffron">{s.status}</span></td>
                <td>{dt(s.current_period_end, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
