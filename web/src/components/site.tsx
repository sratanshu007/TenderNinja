import Link from 'next/link';
import type { PublicSettings } from '@/lib/site';

export function SiteHeader() {
  return (
    <header className="site-head">
      <Link href="/" className="brand-dark">
        <img src="/logo.png" alt="TenderNinja" className="brand-logo" /> TenderNinja
      </Link>
      <nav>
        <Link href="/#pricing">Pricing</Link>
        <Link href="/subscribe">Plan / Autopay</Link>
        <Link href="/contact">Contact</Link>
      </nav>
    </header>
  );
}

export function SiteFooter({ s }: { s: PublicSettings }) {
  return (
    <footer className="site-foot">
      <div>
        <b>{s.company.name}</b><br />
        {s.company.address}<br />
        {s.company.email} · {s.company.phone}
      </div>
      <div className="links">
        <Link href="/privacy">Privacy Policy</Link>
        <Link href="/terms">Terms &amp; Conditions</Link>
        <Link href="/refund">Refund &amp; Cancellation</Link>
        <Link href="/delete-account">Delete account</Link>
        <Link href="/contact">Contact</Link>
      </div>
      <p className="disclaimer">
        TenderNinja ek private service hai. Ye GeM, Bharat Sarkar ya kisi sarkari vibhag se judi ya unke dwara manya nahi hai.
        Tender ki jaankari public portals (gem.gov.in, etender.up.nic.in) se li jaati hai. Bid bharne se pehle original portal pe jaankari zaroor jaanchein.
      </p>
    </footer>
  );
}

export function LegalPage({ title, updated, children, s }: { title: string; updated: string; children: React.ReactNode; s: PublicSettings }) {
  return (
    <div className="site">
      <SiteHeader />
      <main className="legal">
        <h1>{title}</h1>
        <p className="sub">Last updated: {updated}</p>
        {children}
      </main>
      <SiteFooter s={s} />
    </div>
  );
}
