import { NextResponse } from 'next/server';

/** Local/fallback TenderNinja Support Bot (jab Edge Function deploy na ho ya Test Mode ho) */
function answerQuery(msg: string, lang: string): { reply: string; escalate: boolean; subject: string } {
  const q = msg.toLowerCase();
  const isHi = lang === 'hi' || /[\u0900-\u097F]/.test(msg);

  if (/(refund|payment|paisa|kat|razorpay|autopay|billing|charge|bug|error|problem|admin|human|agent|call|complaint|ticket|not working|nahi chal)/.test(q)) {
    return {
      reply: isHi
        ? 'मैं आपकी यह बात हमारे एडमिन टीम को समीक्षा (review) के लिए भेज रहा हूँ। हमारी टीम जल्द ही आपको जवाब देगी।'
        : 'I am sending your query to our Admin team for review. They will answer you shortly.',
      escalate: true,
      subject: msg.trim().slice(0, 60),
    };
  }
  if (/(trial|plan|basic|pro|consultant|upgrade|renew|keyword)/.test(q)) {
    return {
      reply: isHi
        ? 'नए यूज़र को 3 दिन का फ्री ट्रायल (3 कीवर्ड, समरी और मैच स्कोर) मिलता है। प्लान की पूरी जानकारी ऐप के "प्लान" टैब में है, और प्लान लेने/रिन्यू करने के लिए tenderninja.in/subscribe पर जाएं।'
        : 'New users get a 3-day free trial (3 keywords, summary & Match Score). View included features in the Plan tab, and subscribe or renew on tenderninja.in/subscribe.',
      escalate: false,
      subject: 'Plan & trial query',
    };
  }
  if (/(bid seva|bidding|file|service|gem registration|dsc|udyam)/.test(q)) {
    return {
      reply: isHi
        ? 'बिड सेवा या GeM/DSC जैसी किसी भी सेवा के लिए ऐप के "सेवाएं" टैब या टेंडर डिटेल पेज से रिक्वेस्ट भेजें — हमारी टीम आपसे संपर्क करेगी।'
        : 'For Bid Seva or GeM/DSC services, tap the Services tab or the Bid Seva button on any tender detail screen to send a request.',
      escalate: false,
      subject: 'Services query',
    };
  }
  if (/(document|vault|gst|pan|iso|expiry)/.test(q)) {
    return {
      reply: isHi
        ? 'आप Profile → Document Vault में GST, PAN, Udyam, ISO, DSC अपलोड कर सकते हैं। एक्सपायरी से 15 दिन पहले आपको अलर्ट मिल जाएगा।'
        : 'You can upload GST, PAN, Udyam, ISO, and DSC in Profile → Document Vault. You will get an alert 15 days before expiry.',
      escalate: false,
      subject: 'Document Vault query',
    };
  }
  if (/(delete|account)/.test(q)) {
    return {
      reply: isHi
        ? 'अकाउंट डिलीट करने के लिए Profile → Delete account पर जाएं (या tenderninja.in/delete-account)।'
        : 'To delete your account, go to Profile → Delete account (or visit tenderninja.in/delete-account).',
      escalate: false,
      subject: 'Account deletion',
    };
  }
  if (/(tender|match|find|gem|score|summary)/.test(q)) {
    return {
      reply: isHi
        ? 'आपके बिज़नेस कीवर्ड्स, टर्नओवर और अनुभव के आधार पर रोज़ GeM टेंडर मैच होते हैं। नए टेंडर देखने के लिए "टेंडर" टैब में "अभी टेंडर ढूंढें" दबाएं।'
        : 'Tenders are matched daily based on your keywords, turnover, and experience. Tap "Find tenders now" on the Tenders tab anytime.',
      escalate: false,
      subject: 'Tender matching query',
    };
  }

  return {
    reply: isHi
      ? 'मैं इसका सही जवाब नहीं दे पा रहा हूँ — आपकी पूरी क्वेरी हमारे एडमिन टीम को भेजी जा रही है, वे जल्द ही जवाब देंगे।'
      : 'I could not fully resolve this — sending your full query to our Admin team for review. They will answer you shortly.',
    escalate: true,
    subject: msg.trim().slice(0, 60),
  };
}

export async function POST(req: Request) {
  const { message = '', lang = 'hi' } = await req.json().catch(() => ({}));
  const clean = String(message).trim();
  if (!clean) return NextResponse.json({ error: 'message required' }, { status: 400 });
  return NextResponse.json(answerQuery(clean, String(lang)));
}
