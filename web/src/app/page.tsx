import Link from 'next/link';
import { SiteFooter, SiteHeader } from '@/components/site';
import { publicPlans, publicSettings, withGst } from '@/lib/site';

export const revalidate = 300;

const FEATURES = [
  ['📩', 'Roz matched tenders', 'Har subah WhatsApp aur app pe sirf aapke kaam ke GeM aur UP e-Tender.'],
  ['💰', 'Budget filter', '₹10 lakh tak ka kaam karte ho? Bade tender aayenge hi nahi.'],
  ['✅', 'Eligibility check', 'Turnover, experience aur MSE chhoot dekh ke batata hai ki aap bhar sakte ho ya nahi.'],
  ['🇮🇳', 'Hindi summary', '40 page ka tender PDF 5 line me, Hindi me.'],
  ['⏰', 'Deadline + date-change alert', 'Last date se 2 din pehle reminder, aur date badle to turant alert.'],
  ['🤝', 'Bid Seva ₹1,599–2,999', 'Bharna nahi aata? Hamari team documents jaanch ke bid bhar degi. Saath me GeM registration, catalogue, DSC, vendor assessment jaisi sevayein bhi.'],
  ['🗂️', 'Company profile + document vault', 'GSTIN, Udyam, turnover, certificates ek jagah. Expiry se 15 din pehle yaad dilayega.'],
  ['👥', 'CA / Consultant', 'Har client ki poori profile, dashboard, aur client ko roz apne naam se tender report WhatsApp pe.'],
  ['🌐', '11 bhashayein', 'Hindi, English, বাংলা, मराठी, ગુજરાતી, ਪੰਜਾਬੀ, தமிழ், తెలుగు, ಕನ್ನಡ, മലയാളം, ଓଡ଼ିଆ.'],
];

export default async function Home() {
  const [s, plans] = await Promise.all([publicSettings(), publicPlans()]);
  const msme = plans.filter((p) => !String(p.tier).startsWith('consultant'));
  const consultant = plans.filter((p) => String(p.tier).startsWith('consultant'));

  const PlanCard = ({ p }: { p: (typeof plans)[number] }) => (
    <div className={`plan ${p.tier === 'pro' ? 'featured' : ''}`}>
      <h3>{p.name_en} <span className="sub">{p.name_hi}</span></h3>
      <div className="price">₹{Number(p.price_inr).toLocaleString('en-IN')}<span>/{p.billing === 'yearly' ? 'year' : 'month'}</span></div>
      <div className="sub">+ {s.gst_percent}% GST = ₹{withGst(p.price_inr, s.gst_percent).toLocaleString('en-IN')}</div>
      <ul>
        {(p.features_hi ?? []).map((f: string) => <li key={f}>{f}</li>)}
        <li>{p.keyword_limit} keywords{p.client_limit > 1 ? ` · ${p.client_limit} clients` : ''}</li>
      </ul>
      <Link className="btn saffron" href="/subscribe">Autopay lagaiye</Link>
    </div>
  );

  return (
    <div className="site">
      <SiteHeader />
      <section className="hero">
        <h1>Sirf wahi tender jo aap bhar sakte ho.<br />Roz subah, WhatsApp pe, Hindi me.</h1>
        <p>TenderNinja MSME, suppliers aur contractors ke liye GeM aur UP e-Tender assistant hai, jisme budget filter, eligibility check aur Hindi summary hai. CA aur GeM consultants ke liye multi-client account bhi hai.</p>
        <div className="row">
          <a className="btn saffron" href="https://play.google.com/store/apps/details?id=com.tenderninja.app">Play Store se app download karein</a>
          <span className="sub">Pehle 3 din free. Koi card nahi chahiye.</span>
        </div>
      </section>

      <section className="features">
        {FEATURES.map(([i, h, d]) => (
          <div key={h} className="feat"><div className="ic">{i}</div><h3>{h}</h3><p>{d}</p></div>
        ))}
      </section>

      <section id="pricing" className="pricing">
        <h2>Pricing</h2>
        <p className="sub">Autopay (UPI Autopay / card / e-mandate) Razorpay se. Trial ke dauran autopay lagaoge to pehla payment trial khatam hone pe hi katega. Kabhi bhi band kar sakte ho.</p>
        <div className="plans">{msme.map((p) => <PlanCard key={p.code} p={p} />)}</div>
        {consultant.length ? (
          <>
            <h2 style={{ marginTop: 36 }}>CA / GeM Consultant</h2>
            <div className="plans">{consultant.map((p) => <PlanCard key={p.code} p={p} />)}</div>
          </>
        ) : null}
      </section>
      <SiteFooter s={s} />
    </div>
  );
}
