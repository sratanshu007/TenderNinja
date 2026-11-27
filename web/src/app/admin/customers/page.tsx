import Link from 'next/link';
import { dt, live, type Row } from '@/lib/format';
import { supabaseServer } from '@/lib/supabase-server';

export default async function Customers({ searchParams }: { searchParams: Promise<{ q?: string; f?: string }> }) {
  const { q = '', f = 'all' } = await searchParams;
  const sb = await supabaseServer();
  let query = sb.from('admin_customer_overview').select('*').neq('role', 'admin').order('created_at', { ascending: false }).limit(500);
  if (q) query = query.or(`full_name.ilike.%${q.replace(/[,()]/g, ' ')}%,phone.ilike.%${q.replace(/\D/g, '')}%`);
  if (f === 'consultant') query = query.eq('role', 'consultant');
  const { data } = await query;
  let rows = (data ?? []) as Row[];
  if (f === 'trial') rows = rows.filter((r) => r.tier === 'trial' && live(r.current_period_end));
  if (f === 'paid') rows = rows.filter((r) => r.tier !== 'trial' && r.sub_status === 'active' && live(r.current_period_end));
  if (f === 'expired') rows = rows.filter((r) => !live(r.current_period_end));

  return (
    <>
      <div><h1>Customers</h1><div className="sub">{rows.length} customers</div></div>
      <form className="row">
        <input name="q" placeholder="Naam ya phone" defaultValue={q} />
        <select name="f" defaultValue={f}>
          <option value="all">Sab</option><option value="trial">Trial</option><option value="paid">Paid</option>
          <option value="expired">Expired</option><option value="consultant">Consultants</option>
        </select>
        <button>Search</button>
      </form>
      <table>
        <thead><tr><th>Naam</th><th>Phone</th><th>Role</th><th>Plan</th><th>Valid till</th><th>Businesses</th><th>Matches</th><th>Joined</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td><Link href={`/admin/customers/${r.id}`}><b>{r.full_name ?? '—'}</b></Link></td>
              <td>{r.phone ? <a href={`https://wa.me/${r.phone}`} target="_blank">+{r.phone}</a> : '—'}</td>
              <td><span className="badge">{r.role}</span></td>
              <td><span className={`badge ${r.tier === 'trial' ? 'amber' : 'green'}`}>{r.tier} · {r.sub_status}</span></td>
              <td>{live(r.current_period_end) ? dt(r.current_period_end) : <span className="err">Expired</span>}</td>
              <td>{r.business_count} / {r.client_limit}</td>
              <td>{r.match_count}</td>
              <td>{dt(r.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
