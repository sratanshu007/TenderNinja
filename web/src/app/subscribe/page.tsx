'use client';
import { useState } from 'react';
import { SiteHeader } from '@/components/site';
import { supabaseBrowser } from '@/lib/supabase-browser';

/** Website: mobile number → WhatsApp pe personal autopay link (bina password ke, safe) */
export default function Subscribe() {
  const [phone, setPhone] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const digits = phone.replace(/\D/g, '').slice(-10);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    const { data, error } = await supabaseBrowser().functions.invoke('billing', { body: { action: 'request_link', phone: digits } });
    setBusy(false);
    setMsg(error ? 'Kuch gadbad hui, thodi der baad try karein.' : data?.message ?? 'Link bhej diya gaya.');
  };

  return (
    <div className="site">
      <SiteHeader />
      <main className="narrow">
        <h1>Plan lein / Autopay lagaiye</h1>
        <p className="sub">Wahi mobile number daalein jisse TenderNinja app me login kiya hai. Aapke WhatsApp pe ek personal link aayega. Wahan plan chun ke UPI Autopay ya card se autopay laga sakte hain, aur wahin se autopay band bhi kar sakte hain.</p>
        <form className="card form" onSubmit={send}>
          <label>Mobile number
            <div className="row"><b>+91</b><input value={digits} onChange={(e) => setPhone(e.target.value)} inputMode="numeric" maxLength={10} placeholder="98XXXXXXXX" required /></div>
          </label>
          <button className="saffron" disabled={busy || digits.length !== 10}>{busy ? '...' : 'WhatsApp pe link bhejo'}</button>
          {msg ? <div className="ok">{msg}</div> : null}
        </form>
        <p className="sub">Abhi tak app nahi li? Pehle Play Store se TenderNinja install karke login karein. 3 din free trial milega.</p>
      </main>
    </div>
  );
}
