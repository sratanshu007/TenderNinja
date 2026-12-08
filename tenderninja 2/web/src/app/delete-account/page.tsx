'use client';
import { useState } from 'react';
import { SiteHeader } from '@/components/site';
import { supabaseBrowser } from '@/lib/supabase-browser';

/** Google Play ki shart: app ke bahar bhi account delete karne ka tareeka */
export default function DeleteAccount() {
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<'phone' | 'otp' | 'done'>('phone');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const digits = phone.replace(/\D/g, '').slice(-10);
  const sb = supabaseBrowser();

  const sendOtp = async () => {
    setBusy(true); setMsg('');
    const { error } = await sb.auth.signInWithOtp({ phone: '+91' + digits, options: { shouldCreateUser: false } });
    setBusy(false);
    if (error) return setMsg('Is number pe koi account nahi mila, ya OTP nahi gaya.');
    setStep('otp');
  };
  const confirmDelete = async () => {
    setBusy(true); setMsg('');
    const { error } = await sb.auth.verifyOtp({ phone: '+91' + digits, token: otp, type: 'sms' });
    if (error) { setBusy(false); return setMsg('OTP galat hai.'); }
    if (!confirm('Aapka account aur saara data hamesha ke liye delete ho jaayega. Pakka?')) { setBusy(false); await sb.auth.signOut(); return; }
    const { error: e2 } = await sb.functions.invoke('delete-account', { body: {} });
    await sb.auth.signOut();
    setBusy(false);
    if (e2) return setMsg('Delete nahi ho paya. Support se sampark karein.');
    setStep('done');
  };

  return (
    <div className="site">
      <SiteHeader />
      <main className="narrow">
        <h1>Account delete karein</h1>
        <p>Aap TenderNinja app me <b>Profile → Account delete karein</b> se, ya yahan se, apna account delete kar sakte hain.</p>
        <div className="card">
          <h2>Kya delete hoga</h2>
          <ul>
            <li>Aapka profile (naam, mobile number, bhasha)</li>
            <li>Business/client profiles, keywords, WhatsApp number</li>
            <li>Saare matched tenders, status, feedback aur Bid Seva requests</li>
            <li>Notification tokens aur payment links</li>
            <li>Chalu Razorpay autopay turant band ho jaata hai</li>
          </ul>
          <p className="sub">Kanoon ke hisaab se (GST/Income Tax) payment aur invoice ke records 8 saal tak rakhe ja sakte hain. Ye aapke account se jude nahi rehte.</p>
        </div>
        {step === 'done' ? <p className="ok">✓ Aapka account delete ho gaya.</p> : (
          <div className="card form">
            {step === 'phone' ? (
              <>
                <label>Registered mobile number<div className="row"><b>+91</b><input value={digits} onChange={(e) => setPhone(e.target.value)} inputMode="numeric" maxLength={10} /></div></label>
                <button disabled={busy || digits.length !== 10} onClick={sendOtp}>WhatsApp pe OTP bhejo</button>
              </>
            ) : (
              <>
                <label>WhatsApp pe aaya 6 digit OTP<input value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" /></label>
                <button className="saffron" disabled={busy || otp.length !== 6} onClick={confirmDelete}>Account delete karein</button>
              </>
            )}
            {msg ? <p className="err">{msg}</p> : null}
          </div>
        )}
      </main>
    </div>
  );
}
