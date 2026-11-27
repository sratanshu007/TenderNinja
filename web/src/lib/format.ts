export const inr = (n: number | null | undefined) => (n == null ? '—' : '₹' + Math.round(n).toLocaleString('en-IN'));

export const dt = (iso: string | null | undefined, withTime = false) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
};

export const live = (iso: string | null | undefined) => !!iso && new Date(iso).getTime() > Date.now();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;
