import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getBackendAdminSession } from '@/lib/admin-backend';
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
  ['/admin/broadcast', 'Push broadcast'],
  ['/admin/runs', 'Jobs & errors'],
] as const;

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const backendSession = await getBackendAdminSession();
  if (backendSession) {
    if (!backendSession.admin) {
      return (
        <div className="login">
          <div className="card">
            <h1>Access nahi hai</h1>
            <p className="sub">{backendSession.user.phone} admin nahi hai.</p>
            <Link href="/login">Login with Admin Number</Link>
          </div>
        </div>
      );
    }
    return (
      <div className="shell">
        <aside className="side">
          <div className="brand"><img src="/logo.png" alt="TenderNinja" className="brand-logo" /> TenderNinja</div>
          {NAV.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}
          <form action="/auth/signout" method="post"><button className="ghost">Logout</button></form>
        </aside>
        <main className="main">{children}</main>
      </div>
    );
  }

  const { user, admin, debug } = await requireAdmin();
  if (!user) redirect('/login');
  if (!admin) {
    return (
      <div className="login">
        <div className="card">
          <h1>Access nahi hai</h1>
          <p className="sub">{user.email || user.phone} admin nahi hai.</p>
          {debug ? <p className="mono" style={{ fontSize: 12, wordBreak: 'break-all' }}>{debug}</p> : null}
          <form action="/auth/signout" method="post"><button>Logout</button></form>
        </div>
      </div>
    );
  }
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><img src="/logo.png" alt="TenderNinja" className="brand-logo" /> TenderNinja</div>
        {NAV.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}
        <form action="/auth/signout" method="post"><button className="ghost">Logout</button></form>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
