// TenderNinja — tender sources: GeM BidPlus aur UP e-Tender (NIC GePNIC)
export interface RawTender {
  source: 'GEM' | 'UP';
  external_id: string;
  title: string;
  ministry?: string | null;
  department?: string | null;
  organisation?: string | null;
  quantity?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  doc_url?: string | null;
  link: string;
  keyword?: string;
  raw?: unknown;
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const first = (v: unknown) => (Array.isArray(v) ? v[0] : v);
const str = (v: unknown) => (v == null ? '' : String(first(v)).trim());

async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 30000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

// ---------------- GeM ----------------
export class GemClient {
  private cookies = '';
  private csrf = '';

  async init() {
    const res = await fetchWithTimeout('https://bidplus.gem.gov.in/all-bids', { headers: { 'User-Agent': UA } });
    const html = await res.text();
    const setCookies = (res.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
    this.cookies = setCookies.map((c) => c.split(';')[0]).join('; ');
    this.csrf =
      (html.match(/name=["']csrf_bd_gem_nk["'][^>]*value=["']([^"']+)/i) ||
        html.match(/value=["']([^"']+)["'][^>]*name=["']csrf_bd_gem_nk/i) || [])[1] ?? '';
    if (!this.csrf) {
      const m = this.cookies.match(/csrf_gem_cookie=([^;]+)/);
      if (m) this.csrf = m[1];
    }
    if (!this.csrf) throw new Error('GeM CSRF token nahi mila (site badli ho sakti hai)');
  }

  async search(keyword: string, page: number): Promise<RawTender[]> {
    const payload = {
      page,
      param: { searchBid: keyword, searchType: 'fullText' },
      filter: { bidStatusType: 'ongoing_bids', byType: 'all', highBidValue: '', byEndDate: { from: '', to: '' }, sort: 'Bid-Start-Date-Latest' },
    };
    const body = 'payload=' + encodeURIComponent(JSON.stringify(payload)) + '&csrf_bd_gem_nk=' + encodeURIComponent(this.csrf);
    const res = await fetchWithTimeout('https://bidplus.gem.gov.in/all-bids-data', {
      method: 'POST',
      body,
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: 'https://bidplus.gem.gov.in/all-bids',
        Cookie: this.cookies,
      },
    });
    if (!res.ok) throw new Error(`GeM HTTP ${res.status}`);
    const data = await res.json();
    const docs: Record<string, unknown>[] = data?.response?.response?.docs ?? [];
    return docs
      .map((d) => {
        const bidId = str(d.b_id);
        const bidNo = str(d.b_bid_number);
        const url = bidId ? `https://bidplus.gem.gov.in/showbidDocument/${bidId}` : 'https://bidplus.gem.gov.in/all-bids';
        return {
          source: 'GEM' as const,
          external_id: bidNo,
          title: str(d.b_category_name) || bidNo,
          ministry: str(d.ba_official_details_minName) || null,
          department: str(d.ba_official_details_deptName) || null,
          quantity: str(d.b_total_quantity) || null,
          start_date: toIso(str(d.final_start_date_sort)),
          end_date: toIso(str(d.final_end_date_sort)),
          doc_url: bidId ? url : null,
          link: url,
          keyword,
          raw: { b_id: bidId },
        };
      })
      .filter((t) => t.external_id);
  }
}

// ---------------- UP e-Tender ----------------
const decode = (s: string) =>
  s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

export async function fetchUpTenders(): Promise<RawTender[]> {
  const res = await fetchWithTimeout(
    'https://etender.up.nic.in/nicgep/app?page=FrontEndLatestActiveTenders&service=page',
    { headers: { 'User-Agent': UA } },
    45000,
  );
  if (!res.ok) throw new Error(`UP e-Tender HTTP ${res.status}`);
  const html = await res.text();
  const out: RawTender[] = [];
  const seen = new Set<string>();
  for (const row of html.split(/<tr[\s>]/i).slice(1)) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    if (cells.length < 6) continue;
    const txt = cells.map((c) => decode(c.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim());
    if (!/^\d+\.?$/.test(txt[0])) continue;
    const brackets = [...txt[4].matchAll(/\[([^\]]+)\]/g)].map((m) => m[1].trim());
    const tid = brackets.find((b) => /^\d{4}_[A-Za-z0-9]+_\d+_\d+$/.test(b)) || brackets[brackets.length - 1] || txt[4].slice(0, 60);
    if (seen.has(tid)) continue;
    seen.add(tid);
    out.push({
      source: 'UP',
      external_id: tid,
      title: brackets[0] || txt[4],
      organisation: txt[5].replace(/\|\|/g, ' / '),
      start_date: parseNicDate(txt[1]),
      end_date: parseNicDate(txt[2]),
      link: 'https://etender.up.nic.in/nicgep/app',
      doc_url: null,
    });
  }
  return out;
}

// ---------------- Date helpers ----------------
const MON: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/** "05-Dec-2026 05:00 PM" (IST) → ISO */
export function parseNicDate(s: string): string | null {
  const m = String(s || '').match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})(?:\s+(\d{1,2}):(\d{2})\s*(AM|PM)?)?/);
  if (!m) return null;
  let h = m[4] ? parseInt(m[4], 10) : 23;
  if (m[6] && /pm/i.test(m[6]) && h < 12) h += 12;
  if (m[6] && /am/i.test(m[6]) && h === 12) h = 0;
  const mon = MON[m[2].toLowerCase()];
  if (mon == null) return null;
  return new Date(Date.UTC(+m[3], mon, +m[1], h, m[5] ? +m[5] : 59) - 5.5 * 3600e3).toISOString();
}

function toIso(s: string): string | null {
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d.toISOString();
}
