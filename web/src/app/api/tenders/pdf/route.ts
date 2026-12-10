import { NextResponse } from 'next/server';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

async function fetchGemPdfBuffer(bidId: string): Promise<ArrayBuffer | null> {
  if (!bidId) return null;
  const target = `https://bidplus.gem.gov.in/showbidDocument/${bidId}`;
  const res = await fetch(target, {
    headers: { 'User-Agent': UA, Referer: 'https://bidplus.gem.gov.in/all-bids' },
  });
  if (!res.ok) return null;
  const buf = await res.arrayBuffer();
  if (buf.byteLength === 0) return null;
  const head = Buffer.from(buf.slice(0, 5)).toString('ascii');
  if (!head.startsWith('%PDF')) return null;
  return buf;
}

async function parsePdfWithOpenAI(buf: ArrayBuffer) {
  const key = process.env.OPENAI_API_KEY;
  if (!key || buf.byteLength > 8 * 1024 * 1024) return null;
  const model = process.env.OPENAI_PDF_MODEL || process.env.OPENAI_MODEL || 'gpt-4o';
  const baseUrl = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const b64 = Buffer.from(buf).toString('base64');
  const prompt = [
    'Extract exact factual values from this Indian GeM Tender Bid PDF and return ONLY JSON.',
    'Preserve explicit No as false (never null). Leave absent values as null (do NOT invent Estimated Bid Value or Turnover):',
    '{"est_value":number|null,"emd":number|null,"turnover_req_lakh":number|null,"experience_req_years":number|null,',
    '"mse_exemption":boolean|null,"startup_exemption":boolean|null,"mse_preference":boolean|null,',
    '"past_performance_pct":number|null,"bid_offer_validity_days":number|null,"ra_qualification_rule":string|null,',
    '"documents":["complete list of required documents from seller"],',
    '"summary_hi":"📋 GeM पोर्टल — आधिकारिक बिड सारांश\\n• ... (5-7 detailed Hindi bullet points covering Item/BOQ, Quantity, Department, Experience, MSE/Startup Relaxation, MSE Preference, Closing Date, and Required Documents without guessing missing values)"}',
  ].join('\n');

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'file', file: { filename: 'tender.pdf', file_data: `data:application/pdf;base64,${b64}` } },
          ],
        },
      ],
      response_format: { type: 'json_object' },
      max_completion_tokens: 1200,
    }),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
  const raw = json.choices?.[0]?.message?.content ?? '';
  const cleaned = raw.replace(/^```json\s*|```\s*$/gi, '').trim();
  return JSON.parse(cleaned || '{}') as Record<string, unknown>;
}

/** GeM Bid PDF ko serve karta hai (0-byte RA PDF hone par parent_id fallback use karta hai) */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const id = (searchParams.get('id') ?? '').replace(/[^0-9]/g, '');
  const parentId = (searchParams.get('parent_id') ?? '').replace(/[^0-9]/g, '');
  if (!id && !parentId) return NextResponse.json({ error: 'Missing bid id' }, { status: 400 });

  let buf = await fetchGemPdfBuffer(id);
  let fromParentBid = false;
  let usedId = id;

  if (!buf && parentId && parentId !== id) {
    buf = await fetchGemPdfBuffer(parentId);
    if (buf) {
      fromParentBid = true;
      usedId = parentId;
    }
  }

  if (!buf) {
    if (searchParams.get('details') === '1') {
      return NextResponse.json({ error: 'PDF unavailable (0 bytes or missing)' }, { status: 404 });
    }
    return NextResponse.redirect('https://bidplus.gem.gov.in/all-bids');
  }

  if (searchParams.get('details') === '1') {
    const parsed = await parsePdfWithOpenAI(buf).catch(() => null);
    return NextResponse.json({
      ...(parsed ?? {}),
      from_parent_bid: fromParentBid,
      source_pdf_url: `https://bidplus.gem.gov.in/showbidDocument/${usedId}`,
    });
  }

  const dl = searchParams.get('download') === '1';
  return new NextResponse(buf, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${dl ? 'attachment' : 'inline'}; filename="GeM-Bidding-${usedId}.pdf"`,
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
