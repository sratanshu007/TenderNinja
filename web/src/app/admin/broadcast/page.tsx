'use client';
import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase-browser';

export default function Broadcast() {
  const [segment, setSegment] = useState('trial');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const call = async (dry: boolean) => {
    setBusy(true);
    setMsg('');
    const { data, error } = await supabaseBrowser().functions.invoke('broadcast', {
      body: { segment, title, body, dry_run: dry },
    });
    setBusy(false);
    if (error) return setMsg('Error: ' + error.message);
    setMsg(dry ? `${data.targets} devices par jaayega` : `Push bhej diya: ${data.sent} / ${data.targets}`);
  };

  return (
    <>
      <div>
        <h1>Push broadcast (FCM)</h1>
        <div className="sub">Seedha mobile app users ko Firebase Push Notification bhejein (WhatsApp API ke bina).</div>
      </div>
      <div className="form card">
        <label>Kisko
          <select value={segment} onChange={(e) => setSegment(e.target.value)}>
            <option value="all">Sab customers</option>
            <option value="trial">Trial wale</option>
            <option value="paid">Paid</option>
            <option value="expired">Expired (wapas laane ke liye)</option>
            <option value="consultant">Consultants</option>
          </select>
        </label>
        <label>Notification Title<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Aaj ke naye GeM tenders aa gaye" /></label>
        <label>Message Body<textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="App khol kar aaj ke matched tenders dekhein." /></label>
        <div className="row">
          <button onClick={() => call(true)} disabled={busy || !title || !body}>Kitne devices par?</button>
          <button className="saffron" onClick={() => { if (confirm('Pakka sabko push bhejna hai?')) call(false); }} disabled={busy || !title || !body}>Bhejo</button>
        </div>
        {msg ? <div className={msg.startsWith('Error') ? 'err' : 'ok'}>{msg}</div> : null}
      </div>
    </>
  );
}
