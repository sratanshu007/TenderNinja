# TenderNinja — Deploy & Launch Guide

| Folder | Kya hai | Kahan chalega |
|---|---|---|
| `supabase/` | Database, security rules, plan restrictions, aur 17 backend functions (tender, AI, WhatsApp, Razorpay autopay, sevayein, translation, account delete) | Supabase |
| `mobile/` | Android app (Expo SDK 58, target Android 16 / API 36, 11 Indian languages) | Google Play |
| `web/` | Website (home, pricing, autopay page, client report `/r/…`, privacy, terms, refund, delete-account) **+ admin panel `/admin`** | Vercel, apne domain pe (jaise tenderninja.in) |
| `store-listing/` | Play Store icon, feature graphic, description, Data Safety ke jawab | Play Console |

**Payment ka tareeka (Google Play policy ke hisaab se):** app me koi price ya buy button nahi hai. Customer ko WhatsApp pe personal link jaata hai, wo website pe Razorpay **autopay** (UPI Autopay, card ya e-mandate) lagata hai. Trial ke dauran autopay lagaye to pehla charge trial khatam hone pe katta hai. Google ko 0% fee jaati hai.

---

## 0. Accounts
Supabase (Pro, Mumbai region) · OpenAI · Meta WhatsApp Cloud API · Razorpay (Subscriptions chalu karwao) · Expo · Firebase (sirf push ke liye) · Vercel · Google Play Console · ek domain (jaise tenderninja.in).
Computer pe **Node.js 20+** aur `npm i -g supabase eas-cli` chahiye.

## 1. Database
```bash
supabase login
supabase link --project-ref <PROJECT_REF>
supabase db push          # 6 migrations: tables, security, plan restrictions, billing, company profile + services, document storage
```
SQL Editor me `supabase/seed.sql` chalao (6 plans).

## 2. Secrets + functions
```bash
cp supabase/functions/.env.example supabase/functions/.env   # values bharo
supabase secrets set --env-file supabase/functions/.env
supabase functions deploy
```

## 3. Cron jobs
SQL Editor:
```sql
select vault.create_secret('https://<PROJECT_REF>.supabase.co', 'ts_project_url');
select vault.create_secret('<CRON_SECRET>', 'ts_cron_secret');
```
Phir poori `supabase/cron.sql` chalao.

## 4. Login (WhatsApp OTP)
1. Authentication → Sign In / Providers → **Phone** → Enable.
2. Authentication → Hooks → **Send SMS hook** → HTTPS → `https://<PROJECT_REF>.supabase.co/functions/v1/send-sms-hook` → Generate secret → `.env` me `SEND_SMS_HOOK_SECRET` → `supabase secrets set ...` dobara chalao.
3. **Google reviewer ke liye test number:** Phone provider → *Test Phone Numbers and OTPs* → jaise `919999900001=246810`.

## 5. Admin user
Authentication → Users → Add user (email + password, auto confirm). Phir SQL:
```sql
update public.profiles set role = 'admin' where id = (select id from auth.users where email = 'aapka@email.com');
```

## 6. WhatsApp templates (Meta WhatsApp Manager)
Variables ki ginti bilkul yahi rakhna.

| Template | Category | Variables | Text (Hindi) |
|---|---|---|---|
| `tenderninja_otp` | Authentication | OTP + "Copy code" button | Meta khud banata hai |
| `tender_daily_digest` | Utility | 4 | `नमस्ते {{1}}, आज आपके लिए {{2}} नए टेंडर मिले हैं। टॉप टेंडर: {{3}} ऐप में पूरी जानकारी देखें: {{4}}` |
| `tender_deadline_reminder` | Utility | 4 | `नमस्ते {{1}}, याद दिला दें: टेंडर "{{2}}" (ID: {{3}}) की आखिरी तारीख {{4}} है।` |
| `tender_corrigendum` | Utility | 4 | `नमस्ते {{1}}, टेंडर "{{2}}" की आखिरी तारीख {{3}} से बदलकर {{4}} हो गई है।` |
| `service_request_lead` | Utility | 5 | `नई सेवा रिक्वेस्ट: {{1}} — ग्राहक: {{2}} ({{3}}) — फ़ोन: {{4}} — डिटेल: {{5}}` (sirf admin ko jata hai) |
| `client_daily_report` | Utility | 4 | `नमस्ते {{1}}, {{2}} की ओर से: आज आपके लिए {{3}} नए टेंडर मिले हैं। पूरी रिपोर्ट देखें: {{4}}` |
| `consultant_daily_digest` | Utility | 5 | `नमस्ते {{1}}, आज {{2}} क्लाइंट्स के लिए कुल {{3}} नए टेंडर मिले। {{4}} ऐप में देखें: {{5}}` |
| `document_expiry` | Utility | 3 | `नमस्ते {{1}}, आपका {{2}} {{3}} को खत्म हो रहा है। समय पर रिन्यू कराएं ताकि टेंडर भरने में दिक्कत न हो।` |
| `billing_link` | Utility | 2 | `नमस्ते {{1}}, आपका टेंडर निंजा प्लान/ऑटोपे लिंक: {{2}} (7 दिन तक मान्य)` |
| `plan_ending` | Utility (Meta ise Marketing bhi bana sakta hai) | 3 | `नमस्ते {{1}}, आपका टेंडर निंजा प्लान {{2}} खत्म हो रहा है। रोज़ टेंडर पाते रहने के लिए ऑटोपे लगाएं: {{3}}` |

**Regional bhashayein:** Jo bhasha ke templates Meta pe approve karao (jaise `bn`, `mr`, `ta`), unke code secret `WA_TPL_LANGS` me daalo (`hi,en,bn,mr`). Jo approve nahi hain, un users ko WhatsApp Hindi (Marathi/Punjabi) ya English me jayega; app poori unki bhasha me rahegi.

Digest, reminder, corrigendum, client report, consultant digest aur document expiry ke English (`en`) templates bhi same naam se banao:
- digest: `Hello {{1}}, we found {{2}} new tenders for you today. Top tenders: {{3}} See full details in the app: {{4}}`
- reminder: `Hello {{1}}, reminder: tender "{{2}}" (ID: {{3}}) closes on {{4}}.`
- corrigendum: `Hello {{1}}, the closing date of tender "{{2}}" has changed from {{3}} to {{4}}.`
- client_daily_report: `Hello {{1}}, from {{2}}: we found {{3}} new tenders for you today. See the full report: {{4}}`
- consultant_daily_digest: `Hello {{1}}, today we found {{3}} new tenders across {{2}} clients. {{4}} Open the app: {{5}}`
- document_expiry: `Hello {{1}}, your {{2}} expires on {{3}}. Please renew it in time so your bids are not affected.`

## 6b. Sevayein, documents aur bhashayein
- **Sevayein (services):** Admin → **Services & prices** me Bid Seva (₹1,599–2,999) ke saath GeM registration, catalogue, vendor assessment, DSC, Udyam/GST, ISO/BIS, EMD/BG, L1 price analysis, expert call pehle se bani hain. Naam, detail, price badlo ya nayi seva jodo. App se aayi har request **Admin → Service requests** me dikhegi aur `ADMIN_WHATSAPP` pe WhatsApp bhi aayega. Seed ki prices sirf shuruaati andaza hain, apne hisaab se rakh lena.
- **Document vault:** migration `20261124000006_document_storage.sql` private bucket `documents` bana deti hai (5 MB, PDF/JPG/PNG). Expiry se 15 din pehle `alerts` job WhatsApp + push bhejta hai.
- **11 bhashayein:** Hindi, English, বাংলা, मराठी, ગુજરાતી, ਪੰਜਾਬੀ, தமிழ், తెలుగు, ಕನ್ನಡ, മലയാളം, ଓଡ଼ିଆ. Main screens ke strings app me hi hain. Baaki chhote strings user ke pehli baar us bhasha me login karne par `ui-strings` function OpenAI se translate karke DB + phone me cache kar leta hai (ek bhasha ka ek hi baar kharcha, ₹1 se kam). Tender ki summary/reason regional bhasha me `translate` function se aati hai (cache ke saath, plan ki rok lagi rehti hai). Launch se pehle har bhasha ek native speaker se dekh lena.
- **Consultant:** client ki profile me "Daily WhatsApp report to client" on karo → har subah client ko consultant ki firm ke naam se `https://<domain>/r/<token>` link jaata hai. Consultant ko ek combined digest apne number pe. Firm ka naam app → Profile → Firm details me.

## 7. Website + admin (Vercel)
1. Vercel → New Project → **Root Directory: `web`** → env: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
2. Apna domain jodo (jaise `tenderninja.in`).
3. `https://<domain>/admin` pe Step 5 wale email se login karo.
4. **Admin → App settings** me ye bharo:
   - `web_base_url`: apna domain
   - `support_whatsapp`
   - `company`
5. Privacy page me **Grievance Officer ka naam** daalna hai: `web/src/app/privacy/page.tsx` me `[NAAM YAHAN DAALEIN]`.

## 8. Razorpay autopay
1. Razorpay me website `https://<domain>` daal ke account activate karwao. Home, pricing, terms, privacy, refund aur contact ke pages taiyar hain.
2. **Admin → Plans & limits** → har plan pe **"Razorpay pe naya plan banao"** dabao. Plan GST jod ke ban jaayega aur ID apne aap lag jaayegi.
3. Razorpay → Settings → Webhooks → URL `https://<PROJECT_REF>.supabase.co/functions/v1/razorpay-webhook`, secret = `RAZORPAY_WEBHOOK_SECRET`. Events:
   `subscription.authenticated, subscription.activated, subscription.charged, subscription.pending, subscription.halted, subscription.cancelled, subscription.completed, subscription.resumed`
4. Test mode me poora flow chalao (Step 11), phir live keys lagao.

## 9. Mobile app
```bash
cd mobile
cp .env.example .env       # Supabase URL + anon key
npm install        # .npmrc me legacy-peer-deps pehle se on hai
eas login && eas init      # app.json me projectId aa jaayega
eas credentials            # Android → FCM V1 service account key (Firebase) upload
eas build -p android --profile preview      # APK: apne phone pe test
eas build -p android --profile production   # AAB: Play Store
```

## 10. Play Console
`store-listing/PLAY_STORE_LISTING.md` me saara text, Data Safety ke jawab, content rating aur reviewer login ke steps hain. Screenshots APK se khud lene hain.
Pehle **Internal testing → Closed testing** me daalo. Naye personal developer accounts ko production se pehle closed testing ki shart poori karni padti hai, isliye Play Console me apne account ki shart check kar lena.

## 11. Launch se pehle test (test mode)
1. App: bhasha chuno → login → MSME → profile (3 keywords tak trial me) → "Abhi tender dhoondhein" → tender kholo → 👍, Interested, note, Bid Seva → Admin → Service requests me dikhe.
   - Profile → Company profile poori bharo (GSTIN galat daalo → error aana chahiye) → Document vault me GST ki file upload karo aur dekho.
   - Profile → Language dropdown se Tamil chuno → screens Tamil me, tender summary Tamil me aaye.
   - Consultant account: 2 clients jodo → dashboard → "Share report link" → link browser me khul ke tenders dikhaye.
2. Website `/subscribe` → apna number → WhatsApp pe link → Basic chuno → Razorpay test UPI/card se autopay.
   - Admin → Payments me status **authenticated** dikhna chahiye (trial ke dauran).
3. Admin → customer → "Plan badlo" se trial ko 0 din karo → test charge ke baad status **active** hona chahiye.
4. Trial me 4th keyword pe error. Basic plan pe app me: summary 🔒 dikhni chahiye, Match Score nahi dikhna chahiye, aur 6th keyword pe error aana chahiye.
5. `/pay/<link>` pe "Autopay band karein" → Admin me "cancel at end = haan".
6. App → Profile → Account delete → admin me customer gayab hona chahiye, aur Razorpay me subscription cancel.
7. Admin → Settings → `min_app_version` ko `9.0.0` karo → app "Update karein" dikhaye → wapas `1.0.0` karo.

## 12. Settings jo badal sakte ho
- **Admin panel:** plans, price, limits, features, trial ke din, GST, support number, maintenance message, force update.
- **Secrets** (`supabase secrets set`): `AI_SUMMARY_MODE`, `OPENAI_MATCH_MODEL`, `GEM_KEYWORDS_PER_RUN`, `MATCH_BATCH`, `RZ_MONTHLY_COUNT` waghaira. Poori list `.env.example` me hai.

## 13. Abhi ki limits
- GeM aur UP ki live sites pe code abhi nahi chala hai. Pehla `fetch-tenders` run hi asli test hai (Admin → Jobs & errors).
- CPPP/IREPS shamil nahi hain (Phase 2).
- Legal pages ka draft maine likha hai. Launch se pehle kisi CA ya vakeel se ek baar padhwa lena.
