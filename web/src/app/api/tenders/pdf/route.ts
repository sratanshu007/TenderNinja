import { NextResponse } from 'next/server';

/** GeM Bid PDF ko inline serve karta hai taaki Android browser me seedha khul sake */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const id = (searchParams.get('id') ?? '').replace(/[^0-9]/g, '');
  if (!id) return NextResponse.json({ error: 'Missing bid id' }, { status: 400 });

  const target = `https://bidplus.gem.gov.in/showbidDocument/${id}`;
  const res = await fetch(target, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Referer: 'https://bidplus.gem.gov.in/all-bids',
    },
  });
  if (!res.ok) {
    return NextResponse.redirect('https://bidplus.gem.gov.in/all-bids');
  }
  const buf = await res.arrayBuffer();
  const dl = searchParams.get('download') === '1';
  return new NextResponse(buf, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${dl ? 'attachment' : 'inline'}; filename="GeM-Bidding-${id}.pdf"`,
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
