// TenderNinja — GeM bid PDF se text + shartein nikalna
import { extractText, getDocumentProxy } from 'npm:unpdf@2.2.1';

export async function pdfText(url: string, timeoutMs = 25000): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0' }, signal: ctrl.signal });
    if (!res.ok) throw new Error(`PDF HTTP ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > 15 * 1024 * 1024) throw new Error('PDF bahut bada hai');
    const pdf = await getDocumentProxy(buf);
    const { text } = await extractText(pdf, { mergePages: true });
    return Array.isArray(text) ? text.join('\n') : String(text ?? '');
  } finally {
    clearTimeout(t);
  }
}

export interface GemFields {
  est_value: number | null;
  emd: number | null;
  turnover_req_lakh: number | null;
  experience_req_years: number | null;
  mse_exemption: boolean | null;
  startup_exemption: boolean | null;
  mse_preference: boolean | null;
}

const grab = (t: string, re: RegExp) => {
  const m = t.match(re);
  return m ? m[1].trim() : null;
};
const money = (s: string | null) => {
  if (!s) return null;
  const n = parseFloat(s.replace(/,/g, ''));
  return isNaN(n) ? null : n;
};
const lakhs = (s: string | null) => {
  if (!s) return null;
  const n = parseFloat(s.replace(/,/g, ''));
  if (isNaN(n)) return null;
  return /crore/i.test(s) ? n * 100 : n;
};
const yesNo = (t: string, label: string) => {
  const v = grab(t, new RegExp(label + '[\\s\\S]{0,200}?\\b(Yes|No)\\b', 'i'));
  return v == null ? null : /yes/i.test(v);
};

/** GeM bid document ke English labels se values (regex). Jo na mile wo null. */
export function parseGemText(text: string): GemFields {
  const t = (text || '').replace(/\r/g, '');
  const exp = grab(t, /Years\s+of\s+Past\s+Experience[\s\S]{0,160}?(\d+)\s*Year/i);
  return {
    est_value: money(grab(t, /Estimated\s+Bid\s+Value[\s\S]{0,120}?([\d,]+(?:\.\d+)?)/i)),
    emd: money(grab(t, /EMD\s+Amount[\s\S]{0,80}?([\d,]+(?:\.\d+)?)/i)),
    turnover_req_lakh: lakhs(grab(t, /Minimum\s+Average\s+Annual\s+Turnover[\s\S]{0,200}?(\d[\d,.]*\s*(?:Lakh|Crore))/i)),
    experience_req_years: exp ? parseFloat(exp) : null,
    mse_exemption: yesNo(t, 'MSE\\s+Exemption'),
    startup_exemption: yesNo(t, 'Startup\\s+Exemption'),
    mse_preference: yesNo(t, 'MSE\\s+Purchase\\s+Preference'),
  };
}
