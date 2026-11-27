'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase-browser';

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    const sb = supabaseBrowser();
    const res = await sb.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (res.error) return setErr(res.error.message);
    router.push('/admin');
    router.refresh();
  };

  return (
    <div className="login">
      <form className="card" onSubmit={submit}>
        <h1>TenderNinja Admin</h1>
        <p className="sub">Sirf admin login</p>
        <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {err ? <div className="err">{err}</div> : null}
        <button className="saffron" disabled={busy}>{busy ? '...' : 'Login'}</button>
      </form>
    </div>
  );
}
