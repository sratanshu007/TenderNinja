'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase-browser';

const TABLES = [
  'profiles',
  'businesses',
  'matches',
  'service_requests',
  'support_requests',
  'payments',
  'run_logs',
] as const;

const LABEL: Record<string, string> = {
  profiles: 'User update',
  businesses: 'Business update',
  matches: 'Tender match',
  service_requests: 'Service request',
  support_requests: 'Support request',
  payments: 'Payment',
  run_logs: 'Job run',
};

/** Admin panel ko Supabase Realtime (WebSocket) se live rakhta hai */
export function AdminRealtime() {
  const router = useRouter();
  const [status, setStatus] = useState<'connecting' | 'live' | 'error'>('connecting');
  const [lastEvent, setLastEvent] = useState<string>('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const sb = supabaseBrowser();
    const ch = sb.channel('admin-live');

    for (const table of TABLES) {
      ch.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        (payload) => {
          const time = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
          setLastEvent(`${LABEL[table] ?? table} (${payload.eventType}) · ${time}`);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            router.refresh();
          }, 700);
        }
      );
    }

    ch.subscribe((st) => {
      if (st === 'SUBSCRIBED') setStatus('live');
      else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') setStatus('error');
    });

    return () => {
      if (timer.current) clearTimeout(timer.current);
      sb.removeChannel(ch);
    };
  }, [router]);

  const dot = status === 'live' ? '#1E9E5A' : status === 'error' ? '#D64545' : '#F4A300';
  const text = status === 'live' ? 'Live · WebSocket' : status === 'error' ? 'Offline' : 'Connecting…';

  return (
    <div style={{ marginTop: 'auto', padding: '10px 12px', borderRadius: 12, background: 'rgba(255,255,255,0.06)', fontSize: 12, color: '#C9D6EA' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
        <span style={{ width: 8, height: 8, borderRadius: 4, background: dot, display: 'inline-block' }} />
        <span>{text}</span>
      </div>
      {lastEvent ? <div style={{ fontSize: 11, color: '#8FA3C0', marginTop: 4 }}>{lastEvent}</div> : null}
    </div>
  );
}
