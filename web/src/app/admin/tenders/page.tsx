import Link from 'next/link';
import { dt, inr, type Row } from '@/lib/format';
import { supabaseServer } from '@/lib/supabase-server';

export default async function Tenders({ searchParams }: { searchParams: Promise<{ q?: string; src?: string }> }) {
  const { q = '', src = '' } = await searchParams;
  const sb = await supabaseServer();
  let query = sb.from('tenders')
    .select('id,source,external_id,title,department,organisation,end_date,est_value,emd,enriched_at,corrigendum_at,link,created_at')
    .order('created_at', { ascending: false }).limit(200);
  if (q) query = query.ilike('title', `%${q}%`);
  if (src) query = query.eq('source', src);
  const { data } = await query;
  const rows = (data ?? []) as Row[];

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div><h1>Tenders</h1><div className="sub">Naye 200 tenders</div></div>
        <Link href="/admin/tenders/new" className="btn saffron">+ Manual tender</Link>
      </div>
      <form className="row">
        <input name="q" placeholder="Title me khojo" defaultValue={q} />
        <select name="src" defaultValue={src}>
          <option value="">Sab sources</option><option value="GEM">GeM</option><option value="UP">UP</option><option value="MANUAL">Manual</option>
        </select>
        <button>Search</button>
      </form>
      <table>
        <thead><tr><th>Source</th><th>Title</th><th>Buyer</th><th>Closing</th><th>Value</th><th>EMD</th><th>PDF/AI</th><th>Aaya</th></tr></thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td><span className="badge">{t.source}</span></td>
              <td>{t.link ? <a href={t.link} target="_blank">{t.title}</a> : t.title}<br /><span className="mono">{t.external_id}</span>
                {t.corrigendum_at ? <> <span className="badge saffron">date badli</span></> : null}</td>
              <td>{t.department ?? t.organisation ?? '—'}</td>
              <td>{dt(t.end_date, true)}</td>
              <td>{inr(t.est_value)}</td>
              <td>{inr(t.emd)}</td>
              <td>{t.enriched_at ? <span className="badge green">done</span> : t.source === 'GEM' ? <span className="badge amber">pending</span> : '—'}</td>
              <td>{dt(t.created_at, true)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
