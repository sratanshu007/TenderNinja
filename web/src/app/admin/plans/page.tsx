import { AdminCall } from '@/components/AdminCall';
import type { Row } from '@/lib/format';
import { supabaseServer } from '@/lib/supabase-server';
import { createPlan, updatePlan } from '../actions';

export default async function Plans() {
  const sb = await supabaseServer();
  const [{ data }, { data: gst }] = await Promise.all([
    sb.from('plans').select('*').order('sort'),
    sb.from('app_settings').select('value').eq('key', 'gst_percent').maybeSingle(),
  ]);
  const g = Number(gst?.value ?? 18);
  return (
    <>
      <div>
        <h1>Plans &amp; limits</h1>
        <div className="sub">
          Yahan se price, keyword/client limit aur features (Hindi summary, Match Score, date-change alert) badlo. Ye restrictions server pe turant lagti hain.
          Price badalne ke baad <b>&quot;Razorpay pe naya plan banao&quot;</b> dabao, kyunki Razorpay plan badle nahi ja sakte. Purane subscribers purane price pe hi rahenge.
          Razorpay amount = price + {g}% GST.
        </div>
      </div>

      {(data ?? []).map((p: Row) => (
        <div key={p.code} className="card">
          <form action={updatePlan} className="form" style={{ maxWidth: 'none' }}>
            <input type="hidden" name="code" value={p.code} />
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0 }}>{p.name_en} <span className="mono">{p.code} · {p.tier} · {p.billing}</span></h2>
              <label className="row"><input name="active" type="checkbox" defaultChecked={p.active} /> active</label>
            </div>
            <div className="grid">
              <label>Naam (Hindi)<input name="name_hi" defaultValue={p.name_hi} /></label>
              <label>Name (English)<input name="name_en" defaultValue={p.name_en} /></label>
              <label>Price ₹ (GST ke bina)<input name="price_inr" type="number" defaultValue={p.price_inr} /></label>
              <label>Keyword limit<input name="keyword_limit" type="number" defaultValue={p.keyword_limit} /></label>
              <label>Client limit<input name="client_limit" type="number" defaultValue={p.client_limit} /></label>
              <label>Order<input name="sort" type="number" defaultValue={p.sort} /></label>
            </div>
            <div className="row">
              <label className="row"><input name="feat_summary" type="checkbox" defaultChecked={p.feat_summary} /> Hindi summary</label>
              <label className="row"><input name="feat_score" type="checkbox" defaultChecked={p.feat_score} /> Match Score</label>
              <label className="row"><input name="feat_corrigendum" type="checkbox" defaultChecked={p.feat_corrigendum} /> Date-change alert</label>
            </div>
            <div className="two">
              <label>Features list Hindi (har line ek point)<textarea name="features_hi" defaultValue={(p.features_hi ?? []).join('\n')} /></label>
              <label>Features list English<textarea name="features_en" defaultValue={(p.features_en ?? []).join('\n')} /></label>
            </div>
            <label>Razorpay plan ID<input name="razorpay_plan_id" defaultValue={p.razorpay_plan_id ?? ''} placeholder="plan_XXXX" /></label>
            <div className="row">
              <button className="saffron">Save</button>
              <AdminCall body={{ action: 'create_plan', code: p.code }} label="Razorpay pe naya plan banao"
                confirmText={`Razorpay me ₹${Math.round(p.price_inr * (1 + g / 100))}/${p.billing} ka naya plan banega aur ye ID yahan lag jaayegi. Pehle Save kar liya?`} />
            </div>
          </form>
        </div>
      ))}

      <div className="card">
        <h2>Naya plan</h2>
        <form action={createPlan} className="form">
          <div className="two">
            <label>Code<input name="code" required placeholder="pro_quarterly" /></label>
            <label>Tier
              <select name="tier"><option>basic</option><option>pro</option><option>consultant</option><option>consultant_plus</option></select>
            </label>
          </div>
          <div className="two">
            <label>Name (English)<input name="name_en" required /></label>
            <label>Naam (Hindi)<input name="name_hi" /></label>
          </div>
          <div className="grid">
            <label>Price ₹<input name="price_inr" type="number" required /></label>
            <label>Billing<select name="billing"><option>monthly</option><option>yearly</option></select></label>
            <label>Keyword limit<input name="keyword_limit" type="number" defaultValue={5} /></label>
            <label>Client limit<input name="client_limit" type="number" defaultValue={1} /></label>
            <label>Order<input name="sort" type="number" defaultValue={10} /></label>
          </div>
          <div className="row">
            <label className="row"><input name="feat_summary" type="checkbox" /> Hindi summary</label>
            <label className="row"><input name="feat_score" type="checkbox" /> Match Score</label>
            <label className="row"><input name="feat_corrigendum" type="checkbox" /> Date-change alert</label>
          </div>
          <button>Plan banao</button>
        </form>
      </div>
    </>
  );
}
