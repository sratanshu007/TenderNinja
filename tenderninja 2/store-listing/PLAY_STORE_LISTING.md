# TenderNinja — Play Store listing (copy-paste)

## Basic details
- **App name:** TenderNinja: Tender Alerts for MSME
  - Naam me "GeM" ya "Government/Sarkari" mat daalna. Google aisa naam "sarkari app hone ka bhram" maan ke reject kar sakta hai.
- **Default language:** Hindi (hi-IN). English (en-IN) translation bhi daalo. App 11 bhashaon me hai (bn, mr, gu, pa, ta, te, kn, ml, or bhi), chaho to Play listing ki translations bhi jod sakte ho.
- **Category:** Business
- **Tags:** Business, Productivity
- **Contact email:** hello@deificdigital.com
- **Website:** https://tenderninja.in
- **Privacy policy URL:** https://tenderninja.in/privacy
- **Account deletion URL:** https://tenderninja.in/delete-account
- **Ads:** No ads
- **Price:** Free (app free hai, subscription website se)

## Short description (80 characters max)
Hindi: `MSME ke liye roz matched GeM aur UP tender alerts, budget aur eligibility ke saath`
English: `Daily matched GeM & UP tender alerts for MSMEs, with budget & eligibility check`

## Full description (Hindi)
```
TenderNinja chhote business, suppliers aur contractors ke liye tender assistant hai.
Roz subah sirf wahi tenders milte hain jo aapke kaam ke hain aur jo aap bhar sakte hain.

✔ Roz matched tenders: GeM aur UP e-Tender se, WhatsApp aur app notification pe
✔ Budget filter: jaise sirf ₹10 lakh tak ke tender
✔ Eligibility check: turnover, experience aur MSE chhoot ke hisaab se
✔ Aapki bhasha me summary: 40 page ka tender document 5 line me (11 bhashayein)
✔ Deadline reminder aur tarikh badalne ka alert
✔ 👍/👎 feedback: aapki pasand se matching behtar hoti hai
✔ Poori company profile + document vault: GSTIN, Udyam, certificates, expiry reminder
✔ Bid Seva aur dusri sevayein: bid bharna, GeM registration, catalogue, DSC
✔ CA / GeM consultant: clients ka dashboard, aur har client ko roz apne naam se tender report

3 din free trial. Koi card nahi chahiye.

Zaroori jaankari: TenderNinja ek private app hai. Ye GeM, Bharat Sarkar ya kisi sarkari
vibhag se judi ya unke dwara manya nahi hai. Tender ki jaankari public portals
(bidplus.gem.gov.in, etender.up.nic.in) se li jaati hai. Bid bharne se pehle original
portal pe jaankari zaroor jaanchein.

Developer: Deific Enterprises (Deific Digital), Kanpur
```

## Full description (English)
```
TenderNinja is a tender assistant for small businesses, suppliers and contractors.
Every morning you get only the tenders that match your work and that you can actually bid for.

✔ Daily matched tenders from GeM and UP e-Tender, on WhatsApp and app notifications
✔ Budget filter, e.g. only tenders up to ₹10 lakh
✔ Eligibility check based on turnover, experience and MSE exemption
✔ Summaries of long tender documents in 11 Indian languages
✔ Deadline reminders and date-change alerts
✔ 👍/👎 feedback to improve your matches
✔ Full company profile and document vault with expiry reminders
✔ Bid Seva and other services: bid filing, GeM registration, catalogue listing, DSC
✔ For CA / GeM consultants: a client dashboard and a daily tender report sent to each client in your firm's name

3-day free trial. No card needed.

Important: TenderNinja is a private app. It is not affiliated with, or endorsed by, GeM,
the Government of India or any government department. Tender information is collected from
public portals (bidplus.gem.gov.in, etender.up.nic.in). Always verify details on the original
portal before bidding.
```

## Graphics
| Asset | File | Status |
|---|---|---|
| App icon 512×512 | `icon-512.png` | ✅ Taiyar (abhi simple "TS" logo hai; designer se behtar banwa sakte ho) |
| Feature graphic 1024×500 | `feature-graphic-1024x500.png` | ✅ Taiyar |
| Phone screenshots (kam se kam 2, behtar 4–8) | — | ⏳ **Aapko lene hain**: APK install karke Login, Tenders feed, Tender detail, Mera Plan, Profile ke screenshots |

## App access (Google reviewer ke liye login), zaroori
Login WhatsApp OTP se hota hai, jo Google ka reviewer receive nahi kar sakta. Isliye:
1. Supabase → Authentication → Sign In / Providers → Phone → **Test Phone Numbers and OTPs** me ek test number daalo, jaise `919999900001=246810`.
2. Supabase SQL me us user ko lamba trial do (pehli baar login ke baad):
   ```sql
   select admin_set_subscription((select id from auth.users where phone='919999900001'), 'pro', 365, 1);
   ```
   Ye function admin login se chalta hai, isliye ise admin panel → customer → "Plan badlo" se karo (Pro, 365 din).
3. Play Console → App content → **App access** → "All or some functionality is restricted" → Instructions:
   `Login: mobile 9999900001, OTP 246810. Choose "I bid for my own business", enter keywords like "furniture, computer".`

## Data safety form (jawab)
**Data collected:** Yes · **Shared with third parties:** No (service providers sharing nahi mana jaata) · **Encrypted in transit:** Yes · **Users can request deletion:** Yes (in-app + web URL)

| Data type | Collected | Purpose | Optional? |
|---|---|---|---|
| Personal info → Name | Yes | App functionality, Account management | Optional |
| Personal info → Phone number | Yes | Account management (login), App functionality (alerts) | Required |
| Personal info → Email address | Yes | App functionality (company profile) | Optional |
| Personal info → Address | Yes | App functionality (company profile) | Optional |
| Personal info → Other info (business name, GSTIN, PAN, Udyam, turnover, experience, keywords, bank name/IFSC) | Yes | App functionality (matching, services) | Required (name + keywords), rest optional |
| Files and docs | Yes (only files the user picks to upload) | App functionality (document vault) | Optional |
| Financial info → Purchase history | Yes | Account management (subscription status) | Required for paid users |
| App activity → Other user-generated content (feedback, tender status, notes, service requests) | Yes | App functionality, Analytics (matching improvement) | Optional |
| Device or other IDs (push token) | Yes | App functionality (notifications) | Optional |

Not collected: location, contacts, photo library access, audio, messages, browsing history, health, card details (Razorpay ke paas rehti hain, app me nahi).

## Content rating questionnaire
- Category: **Utility, Productivity, Communication or Other**
- Violence, sexual content, gambling, drugs, user-to-user chat/sharing: **No** for all
- Expected rating: **Everyone / 3+**

## Target audience
- Age: **18 and over** only (business app)

## Government apps declaration
Play Console me "Government apps" ya news declaration me batao: **not a government app**. Description aur app ke andar disclaimer + source links pehle se diye hue hain (Login screen, Profile → About).

## Financial features declaration
"My app doesn't provide any financial features". Ye payments app nahi hai, aur subscription website pe hoti hai.
