import type { Row } from '@/lib/format';
import { supabaseServer } from '@/lib/supabase-server';
import { createService, updateService } from '../actions';

export default async function Services() {
  const sb = await supabaseServer();
  const { data } = await sb.from('services').select('*').order('sort');
  return (
    <>
      <div><h1>Services</h1><div className="sub">App ke &quot;Sevayein&quot; tab me yahi dikhti hain. Price range customer ko dikhti hai; final fee request pe set karein.</div></div>
      {(data ?? []).map((s: Row) => (
        <form key={s.code} action={updateService} className="card">
          <input type="hidden" name="code" value={s.code} />
          <div className="row"><b className="mono">{s.code}</b>
            <label><input type="checkbox" name="active" defaultChecked={s.active} /> Active</label>
            <label><input type="checkbox" name="needs_tender" defaultChecked={s.needs_tender} /> Tender se judi</label></div>
          <div className="row">
            <input name="name_hi" defaultValue={s.name_hi} placeholder="Naam (Hindi)" style={{ flex: 1 }} />
            <input name="name_en" defaultValue={s.name_en} placeholder="Name (English)" style={{ flex: 1 }} />
          </div>
          <div className="row">
            <input name="desc_hi" defaultValue={s.desc_hi ?? ''} placeholder="Detail (Hindi)" style={{ flex: 1 }} />
            <input name="desc_en" defaultValue={s.desc_en ?? ''} placeholder="Detail (English)" style={{ flex: 1 }} />
          </div>
          <div className="row">
            <label>₹ min <input name="price_min" type="number" defaultValue={s.price_min ?? ''} style={{ width: 100 }} /></label>
            <label>₹ max <input name="price_max" type="number" defaultValue={s.price_max ?? ''} style={{ width: 100 }} /></label>
            <input name="unit_hi" defaultValue={s.unit_hi ?? ''} placeholder="प्रति टेंडर" style={{ width: 130 }} />
            <input name="unit_en" defaultValue={s.unit_en ?? ''} placeholder="per tender" style={{ width: 130 }} />
            <label>Sort <input name="sort" type="number" defaultValue={s.sort} style={{ width: 70 }} /></label>
            <button>Save</button>
          </div>
        </form>
      ))}
      <form action={createService} className="card">
        <h2>Nayi seva jodein</h2>
        <div className="row">
          <input name="code" placeholder="code (jaise tds_return)" required />
          <input name="name_hi" placeholder="Naam (Hindi)" required />
          <input name="name_en" placeholder="Name (English)" required />
          <input name="price_min" type="number" placeholder="₹ min" style={{ width: 100 }} />
          <input name="price_max" type="number" placeholder="₹ max" style={{ width: 100 }} />
          <label><input type="checkbox" name="needs_tender" /> Tender se judi</label>
          <button>Jodein</button>
        </div>
      </form>
    </>
  );
}
