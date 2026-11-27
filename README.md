# TenderNinja

MSME ke liye GeM / UP e-Tender assistant (SaaS). Isme hai: roz matched tenders, budget filter, eligibility check, summary in 11 languages, Match Score, WhatsApp alerts, detailed company profile + document vault, Bid Seva and other services, CA/Consultant dashboard with daily client reports, aur plan-wise restrictions ke saath Razorpay autopay.

- `supabase/`: Postgres schema + RLS + plan restrictions, 17 Edge Functions (Deno), cron
- `mobile/`: Expo SDK 58 Android app (target API 36), 11 Indian languages
- `web/`: Website (pricing, autopay, client report, legal pages) + admin panel `/admin` (Next.js 16)
- `store-listing/`: Play Store text, graphics, Data Safety ke jawab

Shuru karo: **[DEPLOY_GUIDE.md](./DEPLOY_GUIDE.md)** · Testing: **[PLAY_STORE_QA_REPORT.md](./PLAY_STORE_QA_REPORT.md)**
