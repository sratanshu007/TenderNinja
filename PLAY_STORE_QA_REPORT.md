# TenderNinja — QA & Play Store Readiness Report
Tester: Claude · Date: 24 Nov 2026 · Build: app v1.0.0 (Expo SDK 58)

## Verdict
**Code Play Store me submit karne layak hai.** Policy aur technical shartein code me poori hain. Lekin launch se pehle aapko kuch kaam karne hain (neeche ⏳ wali list), aur ek asli phone pe poora test chalana hai (section 4). Do cheezein abhi live test nahi hui hain: GeM/UP ki asli sites, aur asli WhatsApp/Razorpay accounts. Mere workspace se un tak pahunch nahi hai.

---

## 1. Automated tests jo maine chalaye

| Test | Kaise | Result |
|---|---|---|
| Database schema, 4 migrations | Asli Postgres engine (PGlite) pe chalaye | ✅ Pass |
| Plan restrictions + security | 19 tests: trial = Pro features; Basic me summary/score chhupe; Basic me 6th keyword block; Pro me sab dikhe; expire hone pe feed khali aur matching band; consultant downgrade pe sirf limit tak ke clients; doosre user ka plan/data nahi dikhta; summary seedhe table se nahi padh sakte; trial ke din admin setting se; trial me autopay lagane pe Pro features bane rahein; trial ke baad charge aane tak access na ruke | ✅ 19/19 pass |
| Razorpay webhook signature | Sahi signature, badla hua body, khali signature, khali secret | ✅ 4/4 sahi |
| Backend type-check (16 functions) | `deno check` | ✅ Pass |
| PDF se shartein nikalna | Nakli GeM PDF banaya aur parse kiya | ✅ Value, EMD, turnover, experience, MSE sab sahi |
| OpenAI Batch API helpers | Nakli OpenAI server se upload, status aur result padhna | ✅ Pass |
| Mobile app type-check | `tsc --noEmit` (strict) | ✅ 0 errors |
| Android release bundle | `expo export` → Hermes bytecode | ✅ Bana (3.8 MB) |
| Android native project | `expo prebuild` → manifest aur SDK audit | ✅ (section 2) |
| Website + admin production build | `next build` (22 routes) | ✅ Pass |

## 2. Android audit (Play technical requirements)

| Check | Result |
|---|---|
| Target SDK | **36 (Android 16)**. Naye apps ke liye zaroori level ✅ |
| Permissions (final manifest) | Sirf INTERNET, POST_NOTIFICATIONS, VIBRATE ✅ |
| Hatayi gayi permissions | Storage read/write, SYSTEM_ALERT_WINDOW, RECORD_AUDIO aur READ_PHONE_STATE libraries apne aap jod rahi thin. Testing me pakda aur `tools:node="remove"` se hata diya ✅ |
| `allowBackup` | Pehle `true` tha (login token backup me ja sakta tha). Ab `false` ✅ |
| Notification permission (Android 13+) | Pehli baar tenders screen khulne pe runtime pe maangi jaati hai ✅ |
| App Bundle (AAB) + version code | EAS `production` profile, autoIncrement ✅ |
| Crash screen | Root ErrorBoundary: crash pe "Try again" screen, safed screen nahi ✅ |
| Force update / maintenance | Admin → Settings se ✅ |

## 3. Google Play policy checklist

| Policy | Status | Kya kiya |
|---|---|---|
| **Payments** (in-app subscription pe Play Billing zaroori) | ✅ | App me koi price, buy button ya payment link nahi. Autopay website pe hai, link WhatsApp se app ke bahar jaata hai. App ka "Mera Plan" screen sirf status dikhata hai |
| **Account deletion** (app ke andar + web link) | ✅ | Profile → Account delete; `/delete-account` web page OTP ke saath. Autopay bhi band hota hai |
| **Privacy policy** | ✅ / ⏳ | `/privacy` taiyar. ⏳ Grievance Officer ka naam daalna hai |
| **Government info / misleading claims** | ✅ | Login screen, About screen, website aur description me disclaimer + source links (gem.gov.in, etender.up.nic.in). App ke naam me "GeM/Sarkari" nahi |
| **App access for review** | ⏳ | Supabase test phone number + OTP banana hai, aur Play Console me likhna hai (steps listing doc me) |
| **Data safety form** | ⏳ | Jawab taiyar hain (`store-listing/PLAY_STORE_LISTING.md`), sirf bharne hain |
| **Content rating, target audience 18+** | ⏳ | Jawab taiyar |
| **Store listing graphics** | ✅ / ⏳ | Icon 512 aur feature graphic taiyar. ⏳ Screenshots APK se lene hain |
| **Permissions minimum** | ✅ | Section 2 |
| **Closed testing** (naye personal accounts) | ⏳ | Play Console me apne account ki shart check karo |

## 4. Bugs jo testing me mile aur theek kiye
1. **Trial me autopay lagaya to trial ke baad access ruk jaata:** pehla charge aane tak (minute se ghante) app "plan khatam" dikhata. Fix: 1 din ki grace di, aur trial ke dauran Pro features bane rehte hain.
2. **Faltu Android permissions:** storage, overlay, mic aur phone-state libraries jod rahi thin. Play review me "kyun chahiye" ka sawaal aata. Hata di.
3. **Backup on:** login token cloud backup me jaa sakta tha. Band kiya.
4. **Pro content ki chori:** Basic user API se seedhe Hindi summary padh sakta tha. Ab summary sirf plan check wale server function se milti hai.
5. **Purane in-app Razorpay button** se Play rejection ka khatra tha. Hata diya.
6. **Bina internet ke app khole to hamesha loading:** app atka rehta tha. Ab "Internet check karein + Try again" screen aati hai.
7. **Plan downgrade:** consultant 30 → 10 clients pe aaye to bhi saare clients ki matching chalti. Ab sirf limit tak ki chalti hai.

## 5. Asli phone pe manual test (launch se pehle zaroor karo)
APK (`eas build --profile preview`) Android 10, 13 aur 15/16 wale phones pe:

| # | Test | Expected |
|---|---|---|
| 1 | Install → Login (WhatsApp OTP) | OTP 10 sec me aaye, auto-login |
| 2 | Language dropdown: 11 bhashayein (Profile → Language) | Poora app badle; regional me tender summary bhi us bhasha me |
| 3 | MSME onboarding → profile → "Abhi tender dhoondhein" | 1–2 min me tenders (agar matching tenders hain) |
| 4 | Notification permission | Pehli baar popup; tender alert pe tap karne se tender khule |
| 5 | Tender detail: 👍/👎, Interested, Applied, Won/Lost, note, "Tender kholo" (portal link), Bid Seva + dusri sevayein | Status "Mere Tender" me dikhe; request Admin → Service requests me aaye |
| 6 | Consultant: 2 clients, switcher, "client ko WhatsApp bhejo" | Sahi client ke tenders, WhatsApp khule |
| 7 | Trial: 4th keyword pe error · Basic plan (admin se do) | Summary 🔒, score nahi, 6th keyword pe error |
| 8 | Website autopay (test mode) | Authenticated → active, app me plan update |
| 9 | Airplane mode me app kholo | Crash nahi; "Try again" card |
| 10 | Account delete | Logout + data gayab + Razorpay cancel |
| 11 | Force update (`min_app_version` 9.0.0) | Update screen, Play Store link |
| 12 | Back button, phone rotate, bade font (Accessibility) | Text kate nahi, app crash na ho |
| 13 | Company profile: galat GSTIN/PAN/PIN | Saaf error; sahi bharne pe completeness % badhe |
| 14 | Document vault: PDF upload → view → nayi tareekh | File khule; 15 din se kam pe "expires in" badge |
| 15 | Sevayein tab: GeM registration request | "Meri requests" me "Mil gayi"; admin me status badlo → app me badle |
| 16 | Consultant dashboard: client report toggle + "Share report link" | WhatsApp khule; link browser me client ke tenders dikhaye; "Naya link" ke baad purana band |

## 6. Bache hue risks
- **GeM/UP sites badal sakti hain.** Scraper toote to Admin → Jobs & errors me dikhega. Ye abhi live test nahi hua.
- **WhatsApp template approval:** `plan_ending` ko Meta Marketing category me daal sakta hai, jo mehenga hai. Utility ke liye "aapke account ka plan" jaisi wording rakho.
- **Legal text** maine draft kiya hai. Launch se pehle CA ya vakeel se check karwao.
- **Play policy badalti rehti hai.** Submit karte time Play Console ki warnings dhyan se padhna.
