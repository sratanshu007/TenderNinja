import type { Metadata } from 'next';
import { supabaseServer } from '@/lib/supabase-server';
import type { Row } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Tender report · TenderNinja', robots: { index: false, follow: false } };

const L = {
  hi: { title: 'आज के टेंडर', by: 'आपके कंसल्टेंट', none: 'अभी कोई खुला टेंडर नहीं है। नए टेंडर रोज़ सुबह आते हैं।', closes: 'आखिरी तारीख', value: 'वैल्यू', emd: 'EMD', open: 'टेंडर खोलें', el: 'एलिजिबल', mb: 'जांचें', fresh: 'नया', call: 'कंसल्टेंट से बात करें', expired: 'यह रिपोर्ट अभी उपलब्ध नहीं है। अपने कंसल्टेंट से संपर्क करें।', bad: 'लिंक सही नहीं है या बदल दिया गया है।', score: 'स्कोर', days: 'दिन बाकी', disc: 'टेंडर निंजा एक प्राइवेट सर्विस है, GeM या किसी सरकारी विभाग से जुड़ी नहीं। जानकारी सार्वजनिक पोर्टलों से ली गई है; बिड से पहले मूल डॉक्युमेंट ज़रूर पढ़ें।' },
  en: { title: "Today's tenders", by: 'Your consultant', none: 'No open tenders right now. New tenders arrive every morning.', closes: 'Closes', value: 'Value', emd: 'EMD', open: 'Open tender', el: 'Eligible', mb: 'Check', fresh: 'New', call: 'Talk to your consultant', expired: 'This report is not available right now. Please contact your consultant.', bad: 'This link is not valid or has been changed.', score: 'Score', days: 'days left', disc: 'TenderNinja is a private service, not affiliated with GeM or any government department. Information is from public portals; always read the original documents before bidding.' },
};

const money = (n?: number | null) => n == null ? '—' : n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(2)} L` : `₹${Math.round(n).toLocaleString('en-IN')}`;
const day = (iso?: string | null) => iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—';

export default async function ClientReport({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ lang?: string }> }) {
  const { token } = await params;
  const { lang: qLang } = await searchParams;
  const valid = /^[0-9a-f-]{36}$/i.test(token);
  const sb = await supabaseServer();
  const { data } = valid ? await sb.rpc('client_report', { p_token: token }) : { data: null };
  const r = data as Row | null;
  const lang: 'hi' | 'en' = qLang === 'en' || qLang === 'hi' ? qLang : r?.language === 'hi' ? 'hi' : 'en';
  const t = L[lang];
  const items = (r?.items ?? []) as Row[];
  const phone = String(r?.firm_phone ?? '').replace(/\D/g, '');

  return (
    <div className="report">
      <header className="report-head">
        <div className="brand"><img src="/logo.png" alt="TenderNinja" className="brand-logo" /> TenderNinja</div>
        <a href={`?lang=${lang === 'hi' ? 'en' : 'hi'}`} className="lang">{lang === 'hi' ? 'English' : 'हिंदी'}</a>
      </header>
      {!r ? <div className="card"><p>{t.bad}</p></div> : (
        <>
          <section className="report-hero">
            <div className="sub">{t.by}: <b>{r.firm}</b></div>
            <h1>{r.business}</h1>
            <div className="sub">{t.title} · {day(r.generated_at)} · {items.length}</div>
            {phone ? <a className="btn saffron" href={`https://wa.me/${phone}`} target="_blank">💬 {t.call}</a> : null}
          </section>
          {!r.active ? <div className="card"><p>{t.expired}</p></div> : null}
          {r.active && !items.length ? <div className="card"><p>{t.none}</p></div> : null}
          {items.map((x, i) => {
            const left = x.end_date ? Math.ceil((new Date(x.end_date).getTime() - Date.now()) / 864e5) : null;
            const summary = lang === 'hi' ? x.summary_hi ?? x.summary_en : x.summary_en ?? x.summary_hi;
            const reason = lang === 'hi' ? x.reason_hi ?? x.reason_en : x.reason_en ?? x.reason_hi;
            return (
              <article key={i} className="card tender">
                <div className="row">
                  <span className="badge">{x.source === 'GEM' ? 'GeM' : x.source === 'UP' ? 'UP e-Tender' : x.source}</span>
                  <span className={`badge ${x.verdict === 'eligible' ? 'green' : 'amber'}`}>{x.verdict === 'eligible' ? `✓ ${t.el}` : `? ${t.mb}`}</span>
                  {x.is_new ? <span className="badge saffron">{t.fresh}</span> : null}
                  {x.score != null ? <span className="badge">{t.score} {x.score}</span> : null}
                </div>
                <h3>{x.title}</h3>
                <div className="sub">{x.buyer}</div>
                {reason ? <p>💡 {reason}</p> : null}
                {summary ? <p className="sum">{String(summary).split(' • ').map((s, k) => <span key={k}>• {s}<br /></span>)}</p> : null}
                <div className="meta">
                  <span>{t.closes}: <b>{day(x.end_date)}</b>{left != null ? ` (${left} ${t.days})` : ''}</span>
                  <span>{t.value}: <b>{money(x.est_value)}</b></span>
                  <span>{t.emd}: <b>{money(x.emd)}</b></span>
                  <span className="mono">{x.external_id}</span>
                </div>
                {x.link ? <a className="btn" href={x.link} target="_blank" rel="noopener noreferrer">↗ {t.open}</a> : null}
              </article>
            );
          })}
        </>
      )}
      <p className="sub disc">{t.disc}</p>
    </div>
  );
}
