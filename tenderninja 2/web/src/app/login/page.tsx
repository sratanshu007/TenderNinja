'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { setWebBackendTokens } from '@/lib/backend-api';

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const res = await fetch('/api/admin-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        error?: string;
      };
      if (!res.ok || !data.access_token) {
        return setErr(data.error || 'Login failed');
      }
      setWebBackendTokens(data.access_token, data.refresh_token || '');
      router.push('/admin');
      router.refresh();
    } catch (e) {
      setErr((e as Error).message || 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <form className="card" onSubmit={submit}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src="/logo.png" alt="TenderNinja" width={38} height={38} style={{ borderRadius: '50%' }} />
          <h1 style={{ margin: 0 }}>TenderNinja Admin</h1>
        </div>
        <p className="sub">Admin email & password se login karein</p>
        <input
          type="email"
          placeholder="Admin Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            type={showPassword ? 'text' : 'password'}
            placeholder="Admin Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{ flex: 1 }}
            required
          />
          <button
            type="button"
            className="ghost"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? 'Hide' : 'Show'}
          </button>
        </div>
        {err ? <div className="err">{err}</div> : null}
        <button className="saffron" disabled={busy}>{busy ? 'Signing in...' : 'Login'}</button>
      </form>
    </div>
  );
}
