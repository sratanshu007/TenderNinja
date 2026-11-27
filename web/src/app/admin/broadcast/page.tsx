'use client';
import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase-browser';

export default function Broadcast() {
  const [segment, setSegment] = useState('trial');
  const [template, setTemplate] = useState('');
  const [lang, setLang] = useState('hi');
  const [params, setParams] = useState('{name}');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const call = async (dry: boolean) => {
    setBusy(true);
    setMsg('');
    const { data, error } = await supabaseBrowser().functions.invoke('broadcast', {
      body: { segment, template, lang, params: params.split('|').map((p) => p.trim()).filter(Boolean), dry_run: dry },
    });
    setBusy(false);
    if (error) return setMsg('Error: ' + error.message);
    setMsg(dry ? `${data.targets} logon ko jaayega` : `Bhej diya: ${data.sent} / ${data.targets}`);
  };

  return (
    <>
      <div>
        <h1>WhatsApp broadcast</h1>
        <div className="sub">Sirf Meta se approved template hi bhej sakte hain (Marketing ya Utility). Pehle &quot;Kitne logon ko?&quot; dabakar check karein.</div>
      </div>
      <div className="form card">
        <label>Kisko
          <select value={segment} onChange={(e) => setSegment(e.target.value)}>
            <option value="all">Sab customers</option><option value="trial">Trial wale</option><option value="paid">Paid</option>
            <option value="expired">Expired (wapas laane ke liye)</option><option value="consultant">Consultants</option>
          </select>
        </label>
        <div className="two">
          <label>Template naam<input value={template} onChange={(e) => setTemplate(e.target.value)} placeholder="trial_ending_offer" /></label>
          <label>Language
            <select value={lang} onChange={(e) => setLang(e.target.value)}><option value="hi">hi</option><option value="en">en</option></select>
          </label>
        </div>
        <label>Template variables ({'{{1}}'} | {'{{2}}'} | ...), &quot;|&quot; se alag. {'{name}'} = business ka naam
          <input value={params} onChange={(e) => setParams(e.target.value)} placeholder="{name} | 50% off" />
        </label>
        <div className="row">
          <button onClick={() => call(true)} disabled={busy || !template}>Kitne logon ko?</button>
          <button className="saffron" onClick={() => { if (confirm('Pakka bhejna hai?')) call(false); }} disabled={busy || !template}>Bhejo</button>
        </div>
        {msg ? <div className={msg.startsWith('Error') ? 'err' : 'ok'}>{msg}</div> : null}
      </div>
    </>
  );
}
