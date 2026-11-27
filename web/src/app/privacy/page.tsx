import { LegalPage } from '@/components/site';
import { publicSettings } from '@/lib/site';

export const metadata = { title: 'Privacy Policy — TenderNinja' };

export default async function Privacy() {
  const s = await publicSettings();
  return (
    <LegalPage title="Privacy Policy" updated="24 November 2026" s={s}>
      <p>This Privacy Policy explains how {s.company.name} (&quot;we&quot;, &quot;us&quot;) collects, uses and protects your information when you use the TenderNinja mobile app and website (the &quot;Service&quot;). We process personal data in line with the Digital Personal Data Protection Act, 2023 and the Information Technology Act, 2000 and its rules.</p>

      <h2>1. Information we collect</h2>
      <ul>
        <li><b>Account:</b> mobile number (for WhatsApp OTP login), your name, language preference and account type (business or consultant).</li>
        <li><b>Business profile:</b> business/client name, legal name, firm type, GSTIN, PAN, Udyam number, CIN, GeM seller ID, DPIIT number, MSME and owner category, year of establishment, employees, contact person, email, phone, address, turnover for the last three years, net worth, products, certifications, past orders, bank name and IFSC (no account numbers), WhatsApp number, keywords, tender sources and budget, and notes you enter. Consultants also enter their firm details.</li>
        <li><b>Documents:</b> document numbers, validity dates and any files (PDF/JPG/PNG) you choose to upload to the document vault. Files are stored privately and only you (and the consultant managing the business) can open them.</li>
        <li><b>Usage:</b> tenders matched to you, the status you set (interested, applied, won, lost), your 👍/👎 feedback, notes and service requests (Bid Seva, GeM registration and other services).</li>
        <li><b>Device:</b> a push-notification token, app version and basic crash/error information.</li>
        <li><b>Payments:</b> payments are processed by Razorpay. We receive the subscription status, amount, payment ID and method type. <b>We do not receive or store card numbers, UPI PINs or bank passwords.</b></li>
      </ul>
      <p>We do not access your contacts, location, microphone or camera. The app reads a file only when you pick it yourself in the system file picker to upload a document.</p>
      <p><b>Client reports:</b> if a consultant turns on daily client reports, the client&apos;s WhatsApp number receives a private link to a page listing that client&apos;s matched tenders. The consultant can change the link at any time, which stops the old one.</p>

      <h2>2. How we use it</h2>
      <ul>
        <li>To find tenders that match your business and check eligibility against your budget, turnover and experience.</li>
        <li>To send tender alerts, deadline reminders, date-change alerts, login OTPs and plan/billing messages on WhatsApp and as app notifications.</li>
        <li>To run subscriptions and autopay, provide Bid Seva and other requested services, customer support, and prevent misuse.</li>
        <li>To improve matching quality (for example, using your 👍/👎 feedback).</li>
      </ul>

      <h2>3. Service providers we share data with</h2>
      <ul>
        <li><b>Supabase</b>: database, login and server hosting.</li>
        <li><b>OpenAI</b>: tender documents and your business profile (keywords, budget, turnover, experience; not your phone number) are processed by AI to check eligibility and write summaries.</li>
        <li><b>Meta (WhatsApp Business Platform)</b>: delivery of OTPs and alerts to your WhatsApp number.</li>
        <li><b>Razorpay</b>: payment and autopay processing.</li>
        <li><b>Expo / Google Firebase Cloud Messaging</b>: app push notifications.</li>
      </ul>
      <p>We do not sell your personal data and do not show third-party advertising. We may disclose data if required by law or a lawful order.</p>

      <h2>4. Retention and deletion</h2>
      <p>We keep your data while your account is active. You can delete your account at any time from the app (Profile → Delete account) or at <a href="/delete-account">{s.web_base_url}/delete-account</a>. Deletion removes your profile, business profiles, matches, feedback, Bid Seva requests and notification tokens, and cancels active autopay. Payment and invoice records may be retained as required by tax laws.</p>

      <h2>5. Security</h2>
      <p>Data is encrypted in transit (HTTPS). Access is restricted by row-level security so each user can see only their own data. Payment details stay with Razorpay.</p>

      <h2>6. Your rights</h2>
      <p>You may access, correct or delete your data, withdraw consent, or raise a grievance by contacting us below. Users must be 18 years or older.</p>

      <h2>7. Grievance Officer / Contact</h2>
      <p>Grievance Officer: <b>[NAAM YAHAN DAALEIN]</b><br />{s.company.name}, {s.company.address}<br />Email: {s.company.email} · Phone/WhatsApp: {s.company.phone}<br />We will acknowledge complaints within 24 hours and resolve them within 15 days.</p>

      <h2>8. Disclaimer</h2>
      <p>TenderNinja is a private service and is not affiliated with or endorsed by GeM, the Government of India or any government department. Tender information is collected from public portals such as gem.gov.in and etender.up.nic.in.</p>

      <h2>9. Changes</h2>
      <p>We may update this policy and will notify material changes in the app or on WhatsApp.</p>
    </LegalPage>
  );
}
