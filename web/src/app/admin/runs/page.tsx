import { redirect } from 'next/navigation';
import { adminBackendFetch, getBackendAdminSession } from '@/lib/admin-backend';
import { dt, type Row } from '@/lib/format';

export default async function RunsAdminPage() {
  const session = await getBackendAdminSession();
  if (!session?.admin) redirect('/login');

  const data = await adminBackendFetch<{ items: Row[] }>('/api/admin/runs', session.token);
  const rows = data.items ?? [];

  return (
    <>
      <div>
        <h1>Jobs & Errors ({rows.length})</h1>
        <div className="sub">Scraper, matching, aur cron job run logs</div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Job</th>
            <th>Started</th>
            <th>Status</th>
            <th>Found / New</th>
            <th>Details / Errors</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const st = (r.stats ?? {}) as Record<string, unknown>;
            const status = String(st.status || (r.errors ? 'failed' : 'completed'));
            const found = st.found ?? st.checked ?? st.scraped ?? '—';
            const added = st.new ?? st.notified ?? st.stored ?? '—';
            const reason = r.errors || st.blocked_reason || null;
            return (
              <tr key={r.id}>
                <td><b>{r.job}</b></td>
                <td>{dt(r.started_at, true)}</td>
                <td>
                  <span className={`badge ${status === 'completed' ? '' : 'saffron'}`}>
                    {status}
                  </span>
                </td>
                <td>Found: <b>{String(found)}</b> · New: <b>{String(added)}</b></td>
                <td style={{ maxWidth: 340, whiteSpace: 'normal', wordBreak: 'break-word' }}>
                  {reason ? <span className="err">{String(reason).slice(0, 180)}</span> : <span className="ok">OK</span>}
                </td>
              </tr>
            );
          })}
          {!rows.length ? <tr><td colSpan={5} className="sub">Koi job log nahi</td></tr> : null}
        </tbody>
      </table>
    </>
  );
}
