import { dt, type Row } from '@/lib/format';
import { supabaseServer } from '@/lib/supabase-server';

export default async function Runs() {
  const sb = await supabaseServer();
  const [{ data: runs }, { data: failed }] = await Promise.all([
    sb.from('run_logs').select('*').order('started_at', { ascending: false }).limit(120),
    sb.from('notifications').select('*').eq('status', 'failed').order('created_at', { ascending: false }).limit(50),
  ]);
  return (
    <>
      <div><h1>Jobs &amp; errors</h1><div className="sub">Har cron job ka hisaab. GeM/UP 0 aaye ya error dikhe to yahan dekhein.</div></div>
      <table>
        <thead><tr><th>Job</th><th>Start</th><th>Time</th><th>Stats</th><th>Errors</th></tr></thead>
        <tbody>
          {(runs ?? []).map((r: Row) => {
            const secs = r.finished_at ? Math.round((new Date(r.finished_at).getTime() - new Date(r.started_at).getTime()) / 1000) : null;
            return (
              <tr key={r.id}><td><b>{r.job}</b></td><td>{dt(r.started_at, true)}</td><td>{secs != null ? `${secs}s` : <span className="badge amber">chal raha / ruka</span>}</td>
                <td className="mono">{JSON.stringify(r.stats)}</td>
                <td>{r.errors ? <span className="err mono">{r.errors}</span> : <span className="ok">OK</span>}</td></tr>
            );
          })}
        </tbody>
      </table>
      <div className="card">
        <h2>Failed WhatsApp messages</h2>
        <table>
          <thead><tr><th>Kab</th><th>Type</th><th>Error</th></tr></thead>
          <tbody>
            {(failed ?? []).map((n: Row) => <tr key={n.id}><td>{dt(n.created_at, true)}</td><td>{n.type}</td><td className="mono">{n.error}</td></tr>)}
            {!failed?.length ? <tr><td colSpan={3} className="sub">Koi failed message nahi</td></tr> : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
