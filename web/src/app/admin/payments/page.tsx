import Link from 'next/link';
import { dt, inr, live, type Row } from '@/lib/format';
import { supabaseServer } from '@/lib/supabase-server';

export default async function Payments() {
  const sb = await supabaseServer();
  const [{ data: stats }, { data: pays }, { data: subs }, { data: events }] = await Promise.all([
    sb.rpc('admin_billing_stats'),
    sb.from('payments').select('*,profiles(full_name,phone)').order('created_at', { ascending: false }).limit(200),
    sb.from('subscriptions').select('*,profiles(full_name,phone)').neq('tier', 'trial').order('updated_at', { ascending: false }).limit(300),
    sb.from('billing_events').select('id,event,razorpay_subscription_id,created_at').order('created_at', { ascending: false }).limit(30),
  ]);
  const s = (stats ?? {}) as Row;
  const cards: [string, string | number][] = [
    ['Autopay active', s.autopay_active ?? 0], ['Autopay laga (trial ke baad charge)', s.autopay_waiting ?? 0],
    ['Payment fail (past due)', s.past_due ?? 0], ['Collected (30 din, GST sahit)', inr(s.collected_30d ?? 0)],
  ];
  return (
    <>
      <div><h1>Payments &amp; autopay</h1><div className="sub">Razorpay webhook se apne aap update hota hai</div></div>
      <div className="grid">{cards.map(([l, n]) => <div key={l} className="card stat"><div className="l">{l}</div><div className="n">{n}</div></div>)}</div>

      <div className="card">
        <h2>Payments</h2>
        <table>
          <thead><tr><th>Kab</th><th>Customer</th><th>Plan</th><th>Amount</th><th>Method</th><th>Status</th><th>Payment ID</th></tr></thead>
          <tbody>
            {(pays ?? []).map((p: Row) => (
              <tr key={p.id}><td>{dt(p.created_at, true)}</td>
                <td>{p.profile_id ? <Link href={`/admin/customers/${p.profile_id}`}>{p.profiles?.full_name ?? '—'}</Link> : '(deleted)'}</td>
                <td>{p.plan_code}</td><td>{inr(p.amount_inr)}</td><td>{p.method ?? '—'}</td>
                <td><span className={`badge ${p.status === 'captured' ? 'green' : 'red'}`}>{p.status}</span></td><td className="mono">{p.id}</td></tr>
            ))}
            {!pays?.length ? <tr><td colSpan={7} className="sub">Abhi koi payment nahi</td></tr> : null}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Subscriptions</h2>
        <table>
          <thead><tr><th>Customer</th><th>Plan</th><th>Status</th><th>Valid till</th><th>Cancel at end</th><th>Razorpay ID</th></tr></thead>
          <tbody>
            {(subs ?? []).map((r: Row) => (
              <tr key={r.id}>
                <td><Link href={`/admin/customers/${r.profile_id}`}>{r.profiles?.full_name ?? '—'}</Link><br /><span className="sub">+{r.profiles?.phone}</span></td>
                <td>{r.plan_code ?? r.tier}</td>
                <td><span className={`badge ${r.status === 'active' ? 'green' : r.status === 'authenticated' ? 'saffron' : r.status === 'created' ? 'amber' : 'red'}`}>{r.status}</span></td>
                <td>{live(r.current_period_end) ? dt(r.current_period_end) : <span className="sub">{dt(r.current_period_end)}</span>}</td>
                <td>{r.cancel_at_period_end ? 'haan' : ''}</td>
                <td className="mono">{r.razorpay_subscription_id ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Last Razorpay events</h2>
        <table>
          <thead><tr><th>Kab</th><th>Event</th><th>Subscription</th></tr></thead>
          <tbody>{(events ?? []).map((e: Row) => <tr key={e.id}><td>{dt(e.created_at, true)}</td><td>{e.event}</td><td className="mono">{e.razorpay_subscription_id}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}
