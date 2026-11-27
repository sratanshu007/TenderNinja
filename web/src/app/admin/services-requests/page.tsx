import Link from 'next/link';
import { dt, inr, type Row } from '@/lib/format';
import { supabaseServer } from '@/lib/supabase-server';
import { updateServiceRequest } from '../actions';

const STATUSES = ['new', 'contacted', 'in_progress', 'done', 'cancelled'];

export default async function ServiceRequests({ searchParams }: { searchParams: Promise<{ s?: string; svc?: string }> }) {
  const { s = 'open', svc = '' } = await searchParams;
  const sb = await supabaseServer();
  let q = sb.from('service_requests')
    .select('*,services(name_en,price_min,price_max),businesses(name,whatsapp,city,district,gstin,owner_id),tenders(title,external_id,end_date,link,source)')
    .order('created_at', { ascending: false }).limit(300);
  if (s === 'open') q = q.in('status', ['new', 'contacted', 'in_progress']);
  if (svc) q = q.eq('service_code', svc);
  const [{ data }, { data: services }, { data: stats }] = await Promise.all([
    q, sb.from('services').select('code,name_en').order('sort'), sb.rpc('admin_service_stats'),
  ]);
  const rows = (data ?? []) as Row[];
  const st = (stats ?? {}) as Row;

  return (
    <>
      <div><h1>Service requests</h1><div className="sub">App se aayi har seva ki request (Bid Seva, GeM registration, DSC…). Prices <Link href="/admin/services">Services</Link> me badlein.</div></div>
      <div className="grid">
        {[['Naye', st.new ?? 0], ['Open', st.open ?? 0], ['Done (30 din)', st.done_30d ?? 0], ['Kamai (30 din)', inr(st.revenue_30d ?? 0)]].map(([l, n]) =>
          <div key={String(l)} className="card stat"><div className="l">{l}</div><div className="n">{n}</div></div>)}
      </div>
      <form className="row">
        <select name="s" defaultValue={s}><option value="open">Open</option><option value="all">Sab</option></select>
        <select name="svc" defaultValue={svc}><option value="">Sab sevayein</option>{(services ?? []).map((x: Row) => <option key={x.code} value={x.code}>{x.name_en}</option>)}</select>
        <button>Filter</button>
      </form>
      <table>
        <thead><tr><th>Kab</th><th>Seva</th><th>Customer</th><th>Tender / note</th><th>Update</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{dt(r.created_at, true)}<br /><span className={`badge ${r.status === 'new' ? 'saffron' : ''}`}>{r.status}</span></td>
              <td><b>{r.services?.name_en}</b><br /><span className="sub">{inr(r.services?.price_min)}–{inr(r.services?.price_max)}</span></td>
              <td>
                <Link href={`/admin/customers/${r.businesses?.owner_id}`}><b>{r.businesses?.name}</b></Link><br />
                <span className="sub">{r.businesses?.city ?? r.businesses?.district ?? ''} {r.businesses?.gstin ? `· ${r.businesses.gstin}` : ''}</span><br />
                {r.businesses?.whatsapp ? <a href={`https://wa.me/${r.businesses.whatsapp}`} target="_blank">WhatsApp {r.businesses.whatsapp}</a> : null}
              </td>
              <td>
                {r.tenders ? <>{r.tenders.link ? <a href={r.tenders.link} target="_blank">{r.tenders.title}</a> : r.tenders.title}<br />
                  <span className="mono">{r.tenders.source} · {r.tenders.external_id} · closing {dt(r.tenders.end_date)}</span></> : <span className="sub">—</span>}
                {r.customer_note ? <div>📝 {r.customer_note}</div> : null}
              </td>
              <td>
                <form action={updateServiceRequest} className="row">
                  <input type="hidden" name="id" value={r.id} />
                  <select name="status" defaultValue={r.status}>{STATUSES.map((x) => <option key={x}>{x}</option>)}</select>
                  <input name="assigned_to" placeholder="Kisko diya" defaultValue={r.assigned_to ?? ''} style={{ width: 110 }} />
                  <input name="quoted_inr" type="number" placeholder="Fee ₹" defaultValue={r.quoted_inr ?? ''} style={{ width: 90 }} />
                  <input name="admin_note" placeholder="Note" defaultValue={r.admin_note ?? ''} style={{ width: 150 }} />
                  <button>Save</button>
                </form>
              </td>
            </tr>
          ))}
          {!rows.length ? <tr><td colSpan={5} className="sub">Koi request nahi</td></tr> : null}
        </tbody>
      </table>
    </>
  );
}
