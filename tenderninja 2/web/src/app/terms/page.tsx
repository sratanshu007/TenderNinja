import { LegalPage } from '@/components/site';
import { publicSettings } from '@/lib/site';

export const metadata = { title: 'Terms & Conditions — TenderNinja' };

export default async function Terms() {
  const s = await publicSettings();
  return (
    <LegalPage title="Terms & Conditions" updated="24 November 2026" s={s}>
      <p>These terms govern your use of TenderNinja, operated by {s.company.name}. By creating an account you agree to them.</p>

      <h2>1. The Service</h2>
      <p>TenderNinja collects public tender information from government e-procurement portals, matches it to your business profile, checks indicative eligibility and sends alerts. Paid plans may include Hindi summaries, a Match Score and date-change alerts. Bid Seva (bid filing assistance) and other services listed in the app (such as GeM registration, catalogue listing, DSC and vendor assessment) are separate paid services.</p>

      <h2>2. No government affiliation; accuracy</h2>
      <p>TenderNinja is not affiliated with or endorsed by GeM, the Government of India or any department. Tender data, summaries, eligibility results and the Match Score are generated automatically and may be incomplete, delayed or wrong. <b>Always read the original tender document on the official portal before bidding.</b> The Match Score is not a guarantee of winning. We are not responsible for any bid, EMD, loss or rejection.</p>

      <h2>3. Account</h2>
      <p>You must be 18+ and provide accurate information. You are responsible for activity on your account. Consultants must have their clients&apos; permission to add their details.</p>

      <h2>4. Plans, trial and autopay</h2>
      <ul>
        <li>New accounts get a free trial (currently 3 days) with Pro features.</li>
        <li>Paid plans are billed monthly or yearly in advance through Razorpay autopay (UPI Autopay, card or e-mandate). Prices on the website exclude GST; GST is added at checkout.</li>
        <li>If you set up autopay during the trial, the first charge happens when the trial ends.</li>
        <li>Autopay renews automatically until you cancel it from your payment link page or by contacting support. Cancellation stops future charges; your plan stays active until the end of the paid period.</li>
        <li>If a renewal payment fails, Razorpay will retry. Access may stop after the paid period ends.</li>
        <li>Plan limits (keywords, clients, features) apply as shown on the pricing page and may be updated with notice.</li>
      </ul>

      <h2>5. Bid Seva and other services</h2>
      <p>The app shows an indicative price range for each service; the final fee is confirmed with you before work starts. You remain responsible for the correctness of documents, DSC/OTP authorisation and final submission on the portal.</p>

      <h2>6. Acceptable use</h2>
      <p>Do not misuse the Service, resell data in bulk, attempt to access other users&apos; data or disrupt the systems.</p>

      <h2>7. Liability</h2>
      <p>The Service is provided &quot;as is&quot;. To the extent allowed by law, our total liability is limited to the subscription fees you paid in the 3 months before the claim.</p>

      <h2>8. Termination</h2>
      <p>You can delete your account any time. We may suspend accounts that violate these terms.</p>

      <h2>9. Governing law</h2>
      <p>These terms are governed by the laws of India. Courts at Kanpur, Uttar Pradesh have exclusive jurisdiction.</p>

      <h2>10. Contact</h2>
      <p>{s.company.email} · {s.company.phone}</p>
    </LegalPage>
  );
}
