import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AdminRealtime } from '@/components/AdminRealtime';
import { requireAdmin } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

const NAV = [
  ['/admin', 'Dashboard'],
  ['/admin/customers', 'Customers'],
  ['/admin/services-requests', 'Service requests'],
  ['/admin/support', 'Help & support'],
  ['/admin/services', 'Services & prices'],
  ['/admin/tenders', 'Tenders'],
  ['/admin/payments', 'Payments & autopay'],
  ['/admin/plans', 'Plans & limits'],
  ['/admin/settings', 'App settings'],
  ['/admin/broadcast', 'WhatsApp broadcast'],
  ['/admin/runs', 'Jobs & errors'],
] as const;

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, admin, debug } = await requireAdmin();
  if (!user) redirect('/login');
  if (!admin) {
    return (
      <div className="login">
        <div className="card">
          <h1>Access nahi hai</h1>
          <p className="sub">{user.email} admin nahi hai. Deploy guide me admin banane ka SQL dekhein.</p>
          {debug ? <p className="mono" style={{ fontSize: 12, wordBreak: 'break-all' }}>{debug}</p> : null}
          <form action="/auth/signout" method="post"><button>Logout</button></form>
        </div>
      </div>
    );
  }
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><i>TN</i> TenderNinja</div>
        {NAV.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}
        <AdminRealtime />
        <form action="/auth/signout" method="post"><button className="ghost">Logout</button></form>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
