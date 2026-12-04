import { redirect } from 'next/navigation';
import { adminBackendFetch, getBackendAdminSession } from '@/lib/admin-backend';
import { dt, inr, type Row } from '@/lib/format';

export default async function ServiceRequests({
  searchParams,
}: {
  searchParams: Promise<{ s?: string }>;
}) {
  const session = await getBackendAdminSession();
  if (!session?.admin) redirect('/login');

  const { s = 'all' } = await searchParams;
  const qs = s && s !== 'all' ? `?status=${encodeURIComponent(s)}` : '';
  const data = await adminBackendFetch<{ items: Row[] }>(
    `/api/admin/service-requests${qs}`,
    session.token,
  );
  const rows = data.items ?? [];

  return (
    <>
      <div>
        <h1>Service Requests ({rows.length})</h1>
        <div className="sub">Mobile App se aayi sabhi seva requests (Bid Seva, GeM, DSC…)</div>
      </div>

      <form className="row">
        <select name="s" defaultValue={s}>
          <option value="all">Sab</option>
          <option value="new">New</option>
          <option value="contacted">Contacted</option>
          <option value="in_progress">In Progress</option>
          <option value="done">Done</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <button>Filter</button>
      </form>

      <table>
        <thead>
          <tr>
            <th>Kab</th>
            <th>Seva</th>
            <th>Customer / Business</th>
            <th>Tender / Note</th>
            <th>Quote</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                {dt(r.created_at, true)}
                <br />
                <span className={`badge ${r.status === 'new' ? 'saffron' : ''}`}>{r.status}</span>
              </td>
              <td>
                <b>{r.service_name || r.service_code}</b>
                <br />
                <span className="sub">
                  {r.price_min != null ? `${inr(r.price_min)}–${inr(r.price_max)}` : ''}
                </span>
              </td>
              <td>
                <b>{r.business_name || '—'}</b>
                <br />
                <span className="sub">
                  {r.user_phone || ''} {r.city ? `· ${r.city}` : ''} {r.gstin ? `· ${r.gstin}` : ''}
                </span>
                {r.whatsapp ? (
                  <>
                    <br />
                    <a href={`https://wa.me/${r.whatsapp}`} target="_blank">
                      WhatsApp {r.whatsapp}
                    </a>
                  </>
                ) : null}
              </td>
              <td>
                {r.tender_title ? (
                  <>
                    {r.tender_title}
                    <br />
                    <span className="mono">{r.tender_external_id || ''}</span>
                  </>
                ) : (
                  <span className="sub">—</span>
                )}
                {r.customer_note ? <div>📝 {r.customer_note}</div> : null}
              </td>
              <td>{r.quoted_inr != null ? inr(r.quoted_inr) : '—'}</td>
            </tr>
          ))}
          {!rows.length ? <tr><td colSpan={5} className="sub">Koi request nahi</td></tr> : null}
        </tbody>
      </table>
    </>
  );
}
