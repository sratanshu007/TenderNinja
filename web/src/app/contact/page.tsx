import { LegalPage } from '@/components/site';
import { publicSettings } from '@/lib/site';

export const metadata = { title: 'Contact — TenderNinja' };

export default async function Contact() {
  const s = await publicSettings();
  return (
    <LegalPage title="Contact us" updated="24 November 2026" s={s}>
      <p><b>{s.company.name}</b></p>
      <p>Registered office: {s.company.address}</p>
      <p>Email: <a href={`mailto:${s.company.email}`}>{s.company.email}</a></p>
      <p>Phone / WhatsApp: <a href={`https://wa.me/${s.support_whatsapp}`}>{s.company.phone}</a></p>
      <p className="sub">Support hours: Monday–Saturday, 10:00–19:00 IST</p>
    </LegalPage>
  );
}
