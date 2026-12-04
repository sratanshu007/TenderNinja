import Link from 'next/link';
import { redirect } from 'next/navigation';
import { adminBackendFetch, getBackendAdminSession } from '@/lib/admin-backend';
import { dt, inr, type Row } from '@/lib/format';

export default async function TenderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getBackendAdminSession();
  if (!session?.admin) redirect('/login');

  const { id } = await params;
  const data = await adminBackendFetch<{ tender: Row; matches: Row[] }>(
    `/api/admin/tenders/${encodeURIComponent(id)}`,
    session.token,
  );
  const t = data.tender;
  const matches = data.matches ?? [];

  const keyStats: [string, string][] = [
    ['Est. Value', t.est_value != null ? inr(t.est_value) : 'Not specified'],
    ['EMD', t.emd != null ? inr(t.emd) : 'Not specified'],
    ['Turnover Req.', t.turnover_req_lakh != null ? `₹${t.turnover_req_lakh} Lakh` : 'Not specified'],
    ['Experience Req.', t.experience_req_years != null ? `${t.experience_req_years} Years` : 'Not specified'],
    ['Closing Date', t.end_date ? dt(t.end_date, true) : '—'],
    ['Quantity', t.quantity ? String(t.quantity) : '—'],
  ];

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <Link href="/admin/tenders">← Back to Tenders</Link>
          <h1 style={{ marginTop: 6 }}>{t.title}</h1>
          <div className="sub">
            <span className="badge">{t.source}</span>{' '}
            <span className="mono">{t.external_id}</span>
            {t.location ? ` · ${t.location}` : ''}
          </div>
        </div>
        {t.link ? (
          <a href={t.link} target="_blank" rel="noreferrer">
            <button type="button" className="saffron">Open Source / PDF ↗</button>
          </a>
        ) : null}
      </div>

      <div className="grid">
        {keyStats.map(([label, val]) => (
          <div key={label} className="card stat">
            <div className="l">{label}</div>
            <div className="n" style={{ fontSize: 18 }}>{val}</div>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>Department & Eligibility Details</h2>
        <table>
          <tbody>
            <tr><td><b>Ministry</b></td><td>{t.ministry || '—'}</td></tr>
            <tr><td><b>Department</b></td><td>{t.department || '—'}</td></tr>
            <tr><td><b>Organisation</b></td><td>{t.organisation || '—'}</td></tr>
            <tr><td><b>Location</b></td><td>{t.location || '—'}</td></tr>
            <tr>
              <td><b>MSE / Startup Exemption</b></td>
              <td>
                MSE Exemption: {t.mse_exemption === true ? 'Yes' : t.mse_exemption === false ? 'No' : 'Not specified'} ·{' '}
                Startup Exemption: {t.startup_exemption === true ? 'Yes' : t.startup_exemption === false ? 'No' : 'Not specified'} ·{' '}
                MSE Preference: {t.mse_preference === true ? 'Yes' : t.mse_preference === false ? 'No' : 'Not specified'}
              </td>
            </tr>
            <tr><td><b>Extraction Status</b></td><td className="mono">{t.extraction_status || 'pending'}</td></tr>
          </tbody>
        </table>
      </div>

      {(t.summary_en || t.summary_hi) ? (
        <div className="card">
          <h2>AI Summary</h2>
          {t.summary_hi ? (
            <div style={{ marginBottom: 12 }}>
              <b>Hindi:</b>
              <div style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>{t.summary_hi}</div>
            </div>
          ) : null}
          {t.summary_en ? (
            <div>
              <b>English:</b>
              <div style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>{t.summary_en}</div>
            </div>
          ) : null}
        </div>
      ) : null}

      {Array.isArray(t.documents) && t.documents.length > 0 ? (
        <div className="card">
          <h2>Required Documents ({t.documents.length})</h2>
          <ul>
            {t.documents.map((doc: string, idx: number) => (
              <li key={idx}>{doc}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="card">
        <h2>Matched Customers ({matches.length})</h2>
        <table>
          <thead>
            <tr><th>Business</th><th>User Phone</th><th>Verdict</th><th>Score</th><th>Status</th></tr>
          </thead>
          <tbody>
            {matches.map((m) => (
              <tr key={m.id}>
                <td><b>{m.business_name || '—'}</b></td>
                <td className="mono">{m.user_phone || '—'}</td>
                <td><span className={`badge ${m.verdict === 'eligible' ? 'saffron' : ''}`}>{m.verdict}</span></td>
                <td>{m.score ?? '—'}</td>
                <td>{m.status}</td>
              </tr>
            ))}
            {!matches.length ? <tr><td colSpan={5} className="sub">Abhi kisi business se match nahi hua</td></tr> : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
