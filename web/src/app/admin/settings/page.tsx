import type { Row } from '@/lib/format';
import { supabaseServer } from '@/lib/supabase-server';
import { updateSetting } from '../actions';

const HELP: Record<string, string> = {
  trial_days: 'Naye user ko kitne din ka free trial (number, jaise 7)',
  trial_features: 'Trial me kya milega: {"keyword_limit":25,"summary":true,"score":true,"corrigendum":true}',
  gst_percent: 'GST % (website price aur Razorpay plan amount me judta hai)',
  support_whatsapp: 'Support WhatsApp number, country code ke saath: "919250119045"',
  web_base_url: 'Website ka address, jaise "https://tenderninja.in" (pay link, privacy link isi se bante hain)',
  min_app_version: 'Isse purana app version khulega hi nahi, "Update karein" dikhega. Jaise "1.0.0"',
  maintenance_message: 'null = band. Koi text daaloge to app me sirf ye message dikhega, jaise "2 ghante maintenance"',
  company: 'Website footer, privacy aur terms me company ki details',
};

export default async function Settings() {
  const sb = await supabaseServer();
  const { data } = await sb.from('app_settings').select('*').order('key');
  return (
    <>
      <div><h1>App settings</h1><div className="sub">Values JSON me hain: number bina quotes, text &quot;quotes me&quot;, aur null = khali.</div></div>
      {(data ?? []).map((r: Row) => (
        <form key={r.key} action={updateSetting} className="card form" style={{ maxWidth: 'none' }}>
          <input type="hidden" name="key" value={r.key} />
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <b className="mono">{r.key}</b>
            <span className={`badge ${r.is_public ? 'green' : ''}`}>{r.is_public ? 'app/website ko dikhta hai' : 'sirf server'}</span>
          </div>
          <div className="sub">{HELP[r.key] ?? ''}</div>
          <textarea name="value" defaultValue={JSON.stringify(r.value, null, r.value && typeof r.value === 'object' ? 2 : 0)} className="mono" />
          <div><button>Save</button></div>
        </form>
      ))}
    </>
  );
}
