import Link from 'next/link';
import { redirect } from 'next/navigation';
import { adminBackendFetch, getBackendAdminSession } from '@/lib/admin-backend';
import { dt, inr, type Row } from '@/lib/format';

export default async function TendersAdminPage() {
  const session = await getBackendAdminSession();
  if (!session?.admin) redirect('/login');

  const data = await adminBackendFetch<{ items: Row[]; sources: Row[] }>('/api/admin/tenders', session.token);
  const rows = data.items ?? [];
  const sources = data.sources ?? [];

  return (
    <>
      <div>
        <h1>Tenders ({rows.length})</h1>
        <div className="sub">Kisi bhi tender par click karke uski poori details dekhein</div>
      </div>
      <div className="card">
        <h2>Tender Sources ({sources.length})</h2>
        <div className="row">
          {sources.map((s) => (
            <span key={s.code} className={`badge ${s.enabled ? 'saffron' : ''}`}>
              {s.code}: {s.enabled ? 'Enabled' : 'Disabled'}
            </span>
          ))}
        </div>
      </div>
      <table>
        <thead>
          <tr><th>Source</th><th>Bid / ID</th><th>Title</th><th>Est. Value</th><th>Closing</th></tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td><span className="badge">{t.source}</span></td>
              <td className="mono">
                <Link href={`/admin/tenders/${t.id}`}>{t.external_id}</Link>
              </td>
              <td>
                <Link href={`/admin/tenders/${t.id}`}><b>{t.title}</b></Link>
              </td>
              <td>{t.est_value != null ? inr(t.est_value) : '—'}</td>
              <td>{t.end_date ? dt(t.end_date, true) : '—'}</td>
            </tr>
          ))}
          {!rows.length ? <tr><td colSpan={5} className="sub">Koi tender nahi</td></tr> : null}
        </tbody>
      </table>
    </>
  );
}
