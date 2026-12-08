'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase-browser';

/** Admin edge function button (Razorpay plan banana, pay link, autopay cancel) */
export function AdminCall({ fn = 'admin-billing', body, label, confirmText, className }: {
  fn?: string; body: Record<string, unknown>; label: string; confirmText?: string; className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState('');
  const run = async () => {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(true);
    setOut('');
    const { data, error } = await supabaseBrowser().functions.invoke(fn, { body });
    setBusy(false);
    if (error) {
      let m = error.message;
      try { m = (await (error as unknown as { context: Response }).context.json()).error ?? m; } catch { /* */ }
      return setOut('Error: ' + m);
    }
    setOut(data?.url ? `Link: ${data.url}${data.whatsapp_sent ? ' (WhatsApp pe bhej diya)' : ''}` : data?.razorpay_plan_id ? `Bana: ${data.razorpay_plan_id}` : 'Ho gaya ✓');
    router.refresh();
  };
  return (
    <span className="row">
      <button type="button" className={className} onClick={run} disabled={busy}>{busy ? '...' : label}</button>
      {out ? <span className={out.startsWith('Error') ? 'err' : 'ok'} style={{ wordBreak: 'break-all' }}>{out}</span> : null}
    </span>
  );
}
