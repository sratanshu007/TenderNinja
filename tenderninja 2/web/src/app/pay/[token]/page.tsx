'use client';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { SiteHeader } from '@/components/site';
import type { Row } from '@/lib/format';
import { supabaseBrowser } from '@/lib/supabase-browser';

const dt = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—');

/** WhatsApp wala personal link: plan chuno → Razorpay autopay; autopay band karo */
export default function Pay() {
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<Row | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');

  const call = useCallback(async (action: string, extra: Row = {}) => {
    const { data, error } = await supabaseBrowser().functions.invoke('billing', { body: { action, token, ...extra } });
    if (error) {
      let m = error.message;
      try { m = (await (error as unknown as { context: Response }).context.json()).error ?? m; } catch { /* */ }
      throw new Error(m);
    }
    return data as Row;
  }, [token]);

  const load = useCallback(() => {
    call('info').then(setInfo).catch((e) => setErr(e.message));
  }, [call]);
  useEffect(() => { load(); }, [load]);

  const subscribe = async (code: string) => {
    setBusy(code);
    try {
      const r = await call('subscribe', { plan_code: code });
      window.location.href = r.short_url; // Razorpay ka hosted autopay page
    } catch (e) {
      setErr((e as Error).message);
      setBusy('');
    }
  };
  const cancel = async () => {
    if (!confirm('Autopay band karna hai? Plan is period ke ant tak chalega, uske baad paisa nahi katega.')) return;
    setBusy('cancel');
    try { await call('cancel'); load(); } catch (e) { setErr((e as Error).message); }
    setBusy('');
  };

  if (err && !info) return <div className="site"><SiteHeader /><main className="narrow"><h1>Link kaam nahi kar raha</h1><p className="err">{err}</p><a className="btn" href="/subscribe">Naya link maangein</a></main></div>;
  if (!info) return <div className="site"><SiteHeader /><main className="narrow"><p className="sub">Load ho raha hai...</p></main></div>;

  const f = info.features ?? {};
  const gst = Number(info.gst_percent ?? 18);
  const live = (info.autopays ?? []).filter((a: Row) => ['authenticated', 'active', 'past_due'].includes(a.status) && !a.cancel_at_period_end);

  return (
    <div className="site">
      <SiteHeader />
      <main className="narrow">
        <h1>Namaste {info.profile?.name ?? ''} 🙏</h1>
        <div className="card">
          <h2>Aapka plan</h2>
          <p><b>{f.tier === 'trial' ? 'Free trial' : f.plan_code ?? f.tier ?? '—'}</b> · {f.active ? `${dt(f.ends_at)} tak` : <span className="err">khatam</span>}</p>
          {live.length ? (
            <>
              <p className="ok">✓ Autopay chalu hai ({live[0].plan_code}){live[0].status === 'authenticated' ? '. Pehla payment trial khatam hone pe katega.' : ''}</p>
              <button onClick={cancel} disabled={busy === 'cancel'}>Autopay band karein</button>
            </>
          ) : <p className="sub">Autopay abhi nahi laga hai.</p>}
        </div>

        <h2 style={{ marginTop: 24 }}>{live.length ? 'Plan badlein' : 'Plan chunein'}</h2>
        {f.tier === 'trial' && f.active ? <p className="sub">Abhi autopay lagaoge to bhi pehla payment {dt(f.ends_at)} ko trial khatam hone pe hi katega.</p> : null}
        <div className="plans">
          {(info.plans ?? []).map((p: Row) => (
            <div key={p.code} className={`plan ${p.tier === 'pro' ? 'featured' : ''}`}>
              <h3>{p.name_hi} <span className="sub">{p.name_en}</span></h3>
              <div className="price">₹{Math.round(p.price_inr * (1 + gst / 100)).toLocaleString('en-IN')}<span>/{p.billing === 'yearly' ? 'saal' : 'mahina'}</span></div>
              <div className="sub">₹{p.price_inr} + {gst}% GST</div>
              <ul>
                {(p.features_hi ?? []).map((x: string) => <li key={x}>{x}</li>)}
                <li>{p.keyword_limit} keywords{p.client_limit > 1 ? ` · ${p.client_limit} clients` : ''}</li>
              </ul>
              <button className="saffron" disabled={!p.available || !!busy} onClick={() => subscribe(p.code)}>
                {busy === p.code ? '...' : p.available ? 'Autopay lagaiye' : 'Jald aa raha hai'}
              </button>
            </div>
          ))}
        </div>
        {err ? <p className="err">{err}</p> : null}
        <p className="sub">Payment Razorpay ke secure page pe hota hai (UPI Autopay, debit/credit card, net-banking e-mandate). Plan badalne pe purana autopay apne aap band ho jaata hai. <a href="/refund">Refund &amp; cancellation policy</a></p>
      </main>
    </div>
  );
}
