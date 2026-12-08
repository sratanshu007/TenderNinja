# Is update me kya badla

1. OpenAI (Gemini hata)
   - backend/src/services/ai/gemini.ts : ab OpenAI Chat Completions call karta hai (function ke naam wahi, callers nahi badle)
   - backend/src/config/env.ts, .env.example, .env : GEMINI_* -> OPENAI_API_KEY, OPENAI_MODEL, OPENAI_PDF_MODEL, OPENAI_MATCH_MODEL, OPENAI_FALLBACK_MODEL
   - web/src/app/api/tenders/pdf/route.ts : OpenAI (env: OPENAI_API_KEY, OPENAI_PDF_MODEL)
2. Keyword se related tenders hi
   - NAYI file backend/src/services/tenders/keywordMatch.ts : keyword ke SAARE mukhya shabd title me hone chahiye
   - scraperBridge.ts, gem.ts : unrelated tenders store nahi hote, keywords_hit sahi bharta hai
   - eligibilityEngine.ts : keywords_hit aur products-fallback se match hona band
   - mobile/src/lib/queries.ts, web/src/app/api/tenders/match/route.ts : same filter
3. Free trial: har keyword slot sirf ek baar badal sakte hain
   - supabase/migrations_trial_keyword_swaps.sql  <-- Supabase SQL editor me ek baar RUN karna zaroori hai
   - backend/src/services/tenders/trialKeywords.ts + routes/appData.ts (server-side check)
   - mobile/app/business-form.tsx, mobile/src/lib/supabase.ts

# Deploy se pehle
- backend/.env aur Render me OPENAI_API_KEY daalo (GEMINI key ab use nahi hoti)
- Models (gpt-4o-mini default) apne OpenAI account ke hisaab se OPENAI_MODEL / OPENAI_PDF_MODEL me badal sakte ho. PDF padhne ke liye vision/file-capable model chahiye.
- Migration SQL run karo, phir backend redeploy, phir mobile build.
