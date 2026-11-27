import Link from 'next/link';
import { dt, type Row } from '@/lib/format';
import { supabaseServer } from '@/lib/supabase-server';
import { updateSupportRequest } from '../actions';

const STATUSES = ['open', 'in_progress', 'resolved', 'closed'];

export default async function SupportRequests({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const { s = 'open' } = await searchParams;
  const sb = await supabaseServer();
  let q = sb.from('support_requests')
    .select('*,profiles(full_name,phone),businesses(name,whatsapp)')
    .order('created_at', { ascending: false })
    .limit(300);
  if (s === 'open') q = q.in('status', ['open', 'in_progress']);

  const [{ data, error }, { data: allRows }] = await Promise.all([
    q,
    sb.from('support_requests').select('status'),
  ]);
  const rows = (data ?? []) as Row[];
  const counts = (allRows ?? []).reduce(
    (a, r: Row) => {
      a.total += 1;
      if (r.status === 'open') a.open += 1;
      else if (r.status === 'in_progress') a.in_progress += 1;
      else if (r.status === 'resolved') a.resolved += 1;
      return a;
    },
    { open: 0, in_progress: 0, resolved: 0, total: 0 }
  );

  return (
    <>
      <div>
        <h1>Help &amp; support</h1>
        <div className="sub">App ke Help &amp; Support se aayi saari requests</div>
      </div>
      <div className="grid">
        {[['Open', counts.open], ['In progress', counts.in_progress], ['Resolved', counts.resolved], ['Total', counts.total]].map(([l, n]) => (
          <div key={String(l)} className="card stat"><div className="l">{l}</div><div className="n">{n}</div></div>
        ))}
      </div>
      {error ? <div className="err">{error.message}</div> : null}
      <form className="row">
        <select name="s" defaultValue={s}>
          <option value="open">Open</option>
          <option value="all">Sab</option>
        </select>
        <button>Filter</button>
      </form>
      <table>
        <thead>
          <tr><th>Kab</th><th>Customer</th><th>Subject &amp; Message</th><th>Update</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                {dt(r.created_at, true)}<br />
                <span className={`badge ${r.status === 'open' ? 'saffron' : r.status === 'resolved' ? 'green' : ''}`}>{r.status}</span>
              </td>
              <td>
                <Link href={`/admin/customers/${r.profile_id}`}><b>{r.profiles?.full_name || r.profiles?.phone || 'User'}</b></Link><br />
                {r.profiles?.phone ? <span className="mono">{r.profiles.phone}</span> : null}
                {r.businesses?.name ? <><br /><span className="sub">{r.businesses.name}</span></> : null}
                {r.businesses?.whatsapp ? <><br /><a href={`https://wa.me/${r.businesses.whatsapp}`} target="_blank">WhatsApp {r.businesses.whatsapp}</a></> : null}
              </td>
              <td>
                <b>{r.subject}</b>
                <div className="sub" style={{ whiteSpace: 'pre-wrap' }}>{r.message}</div>
              </td>
              <td>
                <form action={updateSupportRequest} className="row">
                  <input type="hidden" name="id" value={r.id} />
                  <select name="status" defaultValue={r.status}>{STATUSES.map((x) => <option key={x}>{x}</option>)}</select>
                  <input name="admin_note" placeholder="Reply / note" defaultValue={r.admin_note ?? ''} style={{ width: 180 }} />
                  <button>Save</button>
                </form>
              </td>
            </tr>
          ))}
          {!rows.length ? <tr><td colSpan={4} className="sub">Koi support request nahi</td></tr> : null}
        </tbody>
      </table>
    </>
  );
}
