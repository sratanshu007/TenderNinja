import Link from 'next/link';
import { dt, inr, type Row } from '@/lib/format';
import { supabaseServer } from '@/lib/supabase-server';

export default async function Dashboard() {
  const sb = await supabaseServer();
  const [{ data: stats }, { data: runs }, { data: leads }] = await Promise.all([
    sb.rpc('admin_stats'),
    sb.from('run_logs').select('*').order('started_at', { ascending: false }).limit(8),
    sb.from('service_requests').select('id,status,created_at,services(name_en),businesses(name,whatsapp),tenders(title)')
      .in('status', ['new', 'contacted']).order('created_at', { ascending: false }).limit(6),
  ]);
  const s = (stats ?? {}) as Row;
  const cards: [string, string | number][] = [
    ['Users', s.users ?? 0], ['Consultants', s.consultants ?? 0], ['Trial (live)', s.trial ?? 0], ['Paid', s.paid ?? 0],
    ['MRR', inr(s.mrr ?? 0)], ['Tenders (24h)', s.tenders_today ?? 0], ['Matches (24h)', s.matches_today ?? 0],
    ['Alerts sent (24h)', s.alerts_today ?? 0], ['Service requests open', s.services_open ?? 0],
    ['👍 / 👎', `${s.feedback_up ?? 0} / ${s.feedback_down ?? 0}`],
  ];
  return (
    <>
      <div><h1>Dashboard</h1><div className="sub">Aaj ka haal</div></div>
      <div className="grid">
        {cards.map(([l, n]) => <div key={l} className="card stat"><div className="l">{l}</div><div className="n">{n}</div></div>)}
      </div>

      <div className="card">
        <h2>Nayi service requests · <Link href="/admin/services-requests">sab dekhein</Link></h2>
        <table>
          <thead><tr><th>Kab</th><th>Seva</th><th>Business</th><th>WhatsApp</th><th>Tender</th><th>Status</th></tr></thead>
          <tbody>
            {(leads ?? []).map((l: Row) => (
              <tr key={l.id}><td>{dt(l.created_at, true)}</td><td>{l.services?.name_en}</td><td>{l.businesses?.name}</td>
                <td>{l.businesses?.whatsapp ? <a href={`https://wa.me/${l.businesses.whatsapp}`} target="_blank">{l.businesses.whatsapp}</a> : '—'}</td>
                <td>{l.tenders?.title ?? '—'}</td><td><span className="badge saffron">{l.status}</span></td></tr>
            ))}
            {!leads?.length ? <tr><td colSpan={6} className="sub">Koi nayi request nahi</td></tr> : null}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Last jobs · <Link href="/admin/runs">sab dekhein</Link></h2>
        <table>
          <thead><tr><th>Job</th><th>Start</th><th>Stats</th><th>Errors</th></tr></thead>
          <tbody>
            {(runs ?? []).map((r: Row) => (
              <tr key={r.id}><td><b>{r.job}</b></td><td>{dt(r.started_at, true)}</td>
                <td className="mono">{JSON.stringify(r.stats)}</td>
                <td>{r.errors ? <span className="err">{String(r.errors).slice(0, 160)}</span> : <span className="ok">OK</span>}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
