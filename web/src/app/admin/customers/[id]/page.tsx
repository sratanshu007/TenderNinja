import { AdminCall } from '@/components/AdminCall';
import { dt, inr, live, type Row } from '@/lib/format';
import { supabaseServer } from '@/lib/supabase-server';
import { setRole, setSubscription, toggleBusiness } from '../../actions';

export default async function CustomerDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sb = await supabaseServer();
  const [{ data: p }, { data: subs }, { data: biz }, { data: matches }, { data: pays }] = await Promise.all([
    sb.from('profiles').select('*').eq('id', id).maybeSingle(),
    sb.from('subscriptions').select('*').eq('profile_id', id).order('created_at', { ascending: false }),
    sb.from('businesses').select('*').eq('owner_id', id).order('created_at'),
    sb.from('matches').select('id,verdict,score,status,feedback,created_at,businesses!inner(owner_id,name),tenders(title,end_date,est_value)')
      .eq('businesses.owner_id', id).order('created_at', { ascending: false }).limit(30),
    sb.from('payments').select('*').eq('profile_id', id).order('created_at', { ascending: false }).limit(20),
  ]);
  const autopay = (subs ?? []).find((s: Row) => s.razorpay_subscription_id && ['authenticated', 'active', 'past_due'].includes(s.status));
  if (!p) return <h1>Customer nahi mila</h1>;

  return (
    <>
      <div>
        <h1>{p.full_name ?? '—'}</h1>
        <div className="sub">+{p.phone} · {p.role} · {p.language} · joined {dt(p.created_at)}{p.firm_name ? ` · Firm: ${p.firm_name}` : ''}{p.firm_city ? `, ${p.firm_city}` : ''}{p.firm_gstin ? ` · ${p.firm_gstin}` : ''}</div>
      </div>

      <div className="card">
        <h2>Billing / autopay</h2>
        <p>{autopay ? <span className="ok">Autopay: {autopay.plan_code} · {autopay.status}{autopay.cancel_at_period_end ? ' (period ke ant me band)' : ''}</span> : <span className="sub">Autopay nahi laga</span>}</p>
        <div className="row">
          <AdminCall className="saffron" body={{ action: 'send_link', profile_id: id }} label="Pay link WhatsApp pe bhejo" />
          <AdminCall body={{ action: 'send_link', profile_id: id, whatsapp: false }} label="Sirf link banao (copy)" />
          {autopay ? <AdminCall body={{ action: 'cancel_autopay', profile_id: id }} label="Autopay band (period ke ant me)" confirmText="Autopay band karna hai?" /> : null}
          {autopay ? <AdminCall body={{ action: 'cancel_autopay', profile_id: id, immediately: true }} label="Abhi band karo" confirmText="Turant band? Plan abhi khatam ho jaayega." /> : null}
        </div>
        {pays?.length ? (
          <table style={{ marginTop: 12 }}>
            <thead><tr><th>Kab</th><th>Plan</th><th>Amount</th><th>Status</th></tr></thead>
            <tbody>{pays.map((x: Row) => <tr key={x.id}><td>{dt(x.created_at, true)}</td><td>{x.plan_code}</td><td>{inr(x.amount_inr)}</td><td>{x.status}</td></tr>)}</tbody>
          </table>
        ) : null}
      </div>

      <div className="two">
        <div className="card">
          <h2>Plan badlo / trial badhao (manual)</h2>
          <form action={setSubscription} className="form">
            <input type="hidden" name="profile_id" value={id} />
            <label>Tier
              <select name="tier" defaultValue="pro">
                <option value="trial">trial</option><option value="basic">basic</option><option value="pro">pro</option>
                <option value="consultant">consultant</option><option value="consultant_plus">consultant_plus</option>
              </select>
            </label>
            <div className="two">
              <label>Din<input name="days" type="number" defaultValue={30} /></label>
              <label>Client limit<input name="client_limit" type="number" defaultValue={p.role === 'consultant' ? 10 : 1} /></label>
            </div>
            <button className="saffron">Save</button>
          </form>
        </div>
        <div className="card">
          <h2>Role</h2>
          <form action={setRole} className="row">
            <input type="hidden" name="profile_id" value={id} />
            <select name="role" defaultValue={p.role}>
              <option value="msme">msme</option><option value="consultant">consultant</option><option value="admin">admin</option>
            </select>
            <button>Save</button>
          </form>
        </div>
      </div>

      <div className="card">
        <h2>Subscriptions</h2>
        <table>
          <thead><tr><th>Bana</th><th>Tier</th><th>Plan</th><th>Status</th><th>Valid till</th><th>Clients</th><th>Razorpay</th></tr></thead>
          <tbody>
            {(subs ?? []).map((s: Row) => (
              <tr key={s.id}><td>{dt(s.created_at, true)}</td><td>{s.tier}</td><td>{s.plan_code ?? '—'}</td>
                <td><span className={`badge ${s.status === 'active' ? 'green' : s.status === 'trialing' ? 'amber' : ''}`}>{s.status}</span></td>
                <td>{live(s.current_period_end) ? dt(s.current_period_end) : <span className="err">{dt(s.current_period_end)}</span>}</td>
                <td>{s.client_limit}</td><td className="mono">{s.razorpay_subscription_id ?? '—'}</td></tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Businesses / clients</h2>
        <table>
          <thead><tr><th>Naam</th><th>Company</th><th>WhatsApp</th><th>Keywords</th><th>Max value</th><th>Turnover</th><th>Client report</th><th></th></tr></thead>
          <tbody>
            {(biz ?? []).map((b: Row) => (
              <tr key={b.id}><td><b>{b.name}</b>{b.active ? null : <> <span className="badge red">inactive</span></>}</td>
                <td className="sub">{[b.firm_type, b.gstin, b.udyam, b.msme_category, [b.city, b.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || '—'}
                  {b.contact_person ? <><br />{b.contact_person}{b.email ? ` · ${b.email}` : ''}</> : null}</td>
                <td>{b.whatsapp ?? '—'}</td><td>{(b.keywords ?? []).join(', ')}</td>
                <td>{b.max_value_lakh ? `₹${b.max_value_lakh}L` : '—'}</td><td>{b.turnover_lakh ? `₹${b.turnover_lakh}L` : '—'}</td>
                <td>{b.client_alerts ? <span className="badge green">roz WhatsApp</span> : <span className="sub">band</span>}</td>
                <td><form action={toggleBusiness}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="profile_id" value={id} />
                  <input type="hidden" name="active" value={String(!b.active)} /><button>{b.active ? 'Band karo' : 'Chalu karo'}</button></form></td></tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Last 30 matches</h2>
        <table>
          <thead><tr><th>Kab</th><th>Business</th><th>Tender</th><th>Value</th><th>Verdict</th><th>Score</th><th>Status</th><th>Feedback</th></tr></thead>
          <tbody>
            {(matches ?? []).map((m: Row) => (
              <tr key={m.id}><td>{dt(m.created_at)}</td><td>{m.businesses?.name}</td><td>{m.tenders?.title}</td><td>{inr(m.tenders?.est_value)}</td>
                <td><span className={`badge ${m.verdict === 'eligible' ? 'green' : m.verdict === 'maybe' ? 'amber' : 'red'}`}>{m.verdict}</span></td>
                <td>{m.score}</td><td>{m.status}</td><td>{m.feedback === 1 ? '👍' : m.feedback === -1 ? '👎' : ''}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
