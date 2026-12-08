import { LegalPage } from '@/components/site';
import { publicSettings } from '@/lib/site';

export const metadata = { title: 'Refund & Cancellation — TenderNinja' };

export default async function Refund() {
  const s = await publicSettings();
  return (
    <LegalPage title="Refund & Cancellation Policy" updated="24 November 2026" s={s}>
      <h2>Cancellation</h2>
      <ul>
        <li>You can cancel autopay at any time from your personal payment link (website → Plan / Autopay) or by messaging support on WhatsApp.</li>
        <li>After cancellation no further amount is charged. Your plan stays active until the end of the period already paid for.</li>
        <li>Deleting your account also cancels autopay immediately.</li>
      </ul>
      <h2>Refunds</h2>
      <ul>
        <li>Every new account gets a free trial, so subscription fees are generally non-refundable once a billing period starts.</li>
        <li>If you were charged twice, charged after cancelling, or charged because of a technical error on our side, we will refund the extra amount in full within 7 working days of verification.</li>
        <li>Yearly plans cancelled within 7 days of the first yearly charge can get a refund for the unused months (minus one month).</li>
        <li>Fees for Bid Seva and other services are refundable in full if our team has not started the work; otherwise they are non-refundable. Government or third-party fees paid on your behalf (for example DSC or certification fees) are not refundable.</li>
        <li>Approved refunds go back to the original payment method through Razorpay, usually within 5–7 working days.</li>
      </ul>
      <h2>Contact</h2>
      <p>{s.company.email} · WhatsApp {s.company.phone}</p>
    </LegalPage>
  );
}
