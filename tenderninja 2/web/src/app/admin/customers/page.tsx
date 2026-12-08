import { redirect } from 'next/navigation';
import { adminBackendFetch, getBackendAdminSession } from '@/lib/admin-backend';
import { dt, type Row } from '@/lib/format';

export default async function CustomersPage() {
  const session = await getBackendAdminSession();
  if (!session?.admin) redirect('/login');

  const data = await adminBackendFetch<{ items: Row[] }>('/api/admin/customers', session.token);
  const rows = data.items ?? [];

  return (
    <>
      <div>
        <h1>Customers ({rows.length})</h1>
        <div className="sub">Mobile aur Web par login hue sabhi real users</div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Joined</th>
            <th>Phone</th>
            <th>Name</th>
            <th>Role</th>
            <th>Businesses</th>
            <th>Subscription</th>
            <th>Last Login</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((u) => (
            <tr key={u.id}>
              <td>{dt(u.created_at, true)}</td>
              <td className="mono">{u.phone}</td>
              <td>{u.full_name || '—'}</td>
              <td><span className="badge">{u.role}</span></td>
              <td>{u.businesses_count ?? 0}</td>
              <td>
                <span className="badge saffron">{u.tier || 'none'}</span>{' '}
                <span className="sub">{u.sub_status || ''}</span>
              </td>
              <td>{u.last_login_at ? dt(u.last_login_at, true) : '—'}</td>
            </tr>
          ))}
          {!rows.length ? <tr><td colSpan={7} className="sub">Koi user nahi mila</td></tr> : null}
        </tbody>
      </table>
    </>
  );
}
