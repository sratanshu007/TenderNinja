import { addManualTender } from '../../actions';

export default function NewTender() {
  return (
    <>
      <div><h1>Manual tender jodo</h1><div className="sub">Akhbaar / nagar nikay / local tender. Keywords se matching hogi.</div></div>
      <form action={addManualTender} className="form card">
        <label>Title *<input name="title" required placeholder="Supply of steel almirah – Nagar Palika Parishad, Bilhaur" /></label>
        <div className="two">
          <label>Tender / Ref no.<input name="external_id" placeholder="NPP/2026/45" /></label>
          <label>Department / Organisation<input name="organisation" placeholder="Nagar Palika Parishad Bilhaur" /></label>
        </div>
        <div className="two">
          <label>Location<input name="location" placeholder="Kanpur Nagar" /></label>
          <label>Last date *<input name="end_date" type="date" required /></label>
        </div>
        <div className="two">
          <label>Value (₹ lakh)<input name="est_value_lakh" type="number" step="0.01" /></label>
          <label>EMD (₹)<input name="emd" type="number" /></label>
        </div>
        <div className="two">
          <label>Turnover chahiye (₹ lakh)<input name="turnover_req_lakh" type="number" step="0.01" /></label>
          <label>Experience chahiye (saal)<input name="experience_req_years" type="number" /></label>
        </div>
        <label>Keywords (comma se) *<input name="keywords" required placeholder="almirah, furniture, steel" /></label>
        <label>Link<input name="link" type="url" placeholder="https://..." /></label>
        <label>Hindi summary<textarea name="summary_hi" /></label>
        <label>English summary<textarea name="summary_en" /></label>
        <button className="saffron">Save tender</button>
      </form>
    </>
  );
}
