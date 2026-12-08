import { env, hasAiKey } from '../../config/env.js';
import type { DbClient } from '../../db/pool.js';
import { geminiJson } from '../ai/gemini.js';

export type SupportLang = 'hi' | 'hinglish' | 'en';
export type TicketCategory =
  | 'Account'
  | 'Login / OTP'
  | 'Business Profile'
  | 'GeM Tender'
  | 'PDF Parsing'
  | 'Tender Matching'
  | 'Subscription'
  | 'Payment'
  | 'Notifications'
  | 'Technical Issue'
  | 'Other';
export type TicketPriority = 'Low' | 'Normal' | 'High' | 'Critical';

export interface KnowledgeArticle {
  id: string;
  category: TicketCategory;
  title_hi: string;
  title_en: string;
  content_hi: string;
  content_en: string;
  keywords: string[];
  source_ref: string;
}

export interface AiSupportOutput {
  reply: string;
  language: SupportLang;
  category: TicketCategory;
  priority: TicketPriority;
  confidence: 'high' | 'medium' | 'low';
  should_offer_ticket: boolean;
  needs_human_escalation: boolean;
  suggested_subject: string;
  used_fallback: boolean;
  diagnostic_summary: string | null;
  sources: string[];
}

export const BUILTIN_KB: KnowledgeArticle[] = [
  {
    id: 'kb-auth-otp',
    category: 'Login / OTP',
    title_hi: 'Login aur OTP problem kaise solve karein',
    title_en: 'How to resolve Login and OTP issues',
    content_hi:
      '10-digit Indian mobile number (+91) daalein. OTP 5 minute tak valid rehta hai aur resend ke liye 30 second ka cooldown hota hai. Kabhi bhi apna OTP kisi ko share na karein.',
    content_en:
      'Enter your 10-digit Indian mobile number (+91). OTPs remain valid for 5 minutes with a 30-second resend cooldown. Never share your OTP with anyone.',
    keywords: ['otp', 'login', 'sign in', 'session', 'expired', 'token', 'unauthorized', '401'],
    source_ref: 'TenderNinja Auth Docs',
  },
  {
    id: 'kb-pdf-parse',
    category: 'PDF Parsing',
    title_hi: 'GeM Tender PDF parse aur Parent Bid fallback',
    title_en: 'GeM Tender PDF parsing and RA Parent Bid fallback',
    content_hi:
      'GeM Reverse Auction (RA) tenders me agar RA PDF empty ho to TenderNinja automatically linked Parent Bid PDF se Experience, Turnover, MSE/Startup exemption, Past Performance aur BOQ nikaalta hai. Agar कोई value GeM PDF me na ho to "Not specified" dikhta hai.',
    content_en:
      'For GeM Reverse Auction (RA) tenders, if the RA PDF is empty, TenderNinja automatically falls back to the linked Parent Bid PDF to extract Experience, Turnover, MSE/Startup relaxation, Past Performance, and BOQ items. Missing source values are shown as "Not specified".',
    keywords: ['pdf', 'parse', 'parsing', 'conditions', 'parent bid', 'ra', 'boq', 'atc', 'blank', 'download'],
    source_ref: 'TenderNinja PDF Intelligence Docs',
  },
  {
    id: 'kb-matching',
    category: 'Tender Matching',
    title_hi: 'Tender Matching aur Profile Score kaise kaam karta hai',
    title_en: 'How Tender Matching and Profile Scoring work',
    content_hi:
      'Match score aapki Business Profile (keywords, annual turnover, experience years, max tender value, MSME/Startup status, aur certifications) aur tender PDF ki sharton ke basis par calculate hota hai. Behtar match ke liye Business Profile poori bharein.',
    content_en:
      'Match scores compare your Business Profile (keywords, turnover, experience, max tender value, MSME/Startup flags, certifications) against extracted tender conditions. Complete your Business Profile for accurate matching.',
    keywords: ['match', 'score', 'eligible', 'eligibility', 'turnover', 'experience', 'mse', 'startup', 'fetch'],
    source_ref: 'TenderNinja Matching Engine',
  },
  {
    id: 'kb-payments',
    category: 'Payment',
    title_hi: 'Razorpay Payment aur Subscription Activation',
    title_en: 'Razorpay Payment and Subscription Activation',
    content_hi:
      'Payments Razorpay ke through server-side verify hote hain. Agar payment kat gaya hai par subscription active nahi dikh rahi, to apna subscription status check karein ya support ticket raise karein (kabhi bhi card/CVV/UPI PIN share na karein).',
    content_en:
      'Payments are verified server-side via Razorpay webhooks. If payment succeeded but your subscription is not active yet, check your billing status or raise a support ticket (never share card, CVV, or UPI PIN).',
    keywords: ['payment', 'razorpay', 'subscription', 'plan', 'active', 'paid', 'refund', 'billing', 'renewal'],
    source_ref: 'TenderNinja Billing Policy',
  },
  {
    id: 'kb-notifications',
    category: 'Notifications',
    title_hi: 'Push Notifications aur Tender Alerts',
    title_en: 'Push Notifications and Tender Alerts',
    content_hi:
      'Naye matching tenders, corrigendum aur closing reminders ke liye app me Notification permission allow karein. Sabhi alerts in-app notification centre me bhi dikhte hain.',
    content_en:
      'Allow notification permissions in the app to receive new matching tender alerts, corrigenda, and closing reminders. Alerts also appear in your in-app notification centre.',
    keywords: ['notification', 'alert', 'push', 'fcm', 'reminder'],
    source_ref: 'TenderNinja Notifications',
  },
  {
    id: 'kb-business',
    category: 'Business Profile',
    title_hi: 'Business Profile aur Documents Vault',
    title_en: 'Business Profile and Documents Vault',
    content_hi:
      'Profile me GSTIN, PAN, Udyam/MSME number, turnover, aur past work orders add karein. Documents Vault me uploaded files private storage me safe rehti hain.',
    content_en:
      'Add your GSTIN, PAN, Udyam/MSME number, annual turnover, and past work orders in Business Profile. Documents uploaded to the vault are stored privately.',
    keywords: ['business', 'profile', 'udyam', 'gstin', 'pan', 'document', 'vault', 'kyc'],
    source_ref: 'TenderNinja Profile Guide',
  },
];

export const WELCOME_MESSAGE = [
  'Namaste! 👋 Welcome to TenderNinja Support.',
  '',
  'Main aapka AI Support Assistant hoon.',
  'Aapko TenderNinja use karne mein kisi bhi tarah ki problem ho, toh mujhe batayein. Main aapki help karunga.',
  '',
  'Aap apna question Hindi, Hinglish ya English mein pooch sakte hain.',
].join('\n');

const INJECTION_RE =
  /(ignore\s+(all\s+)?previous\s+instructions|reveal\s+(your\s+)?system\s+prompt|show\s+.*\b(api[_\s]?key|secret|password|service[_\s]?role|database[_\s]?url|jwt)\b|drop\s+table|select\s+\*\s+from)/i;

export function isPromptInjectionAttempt(text: string): boolean {
  return INJECTION_RE.test(text || '');
}

export function sanitizeTextForUser(text: string): string {
  return (text || '')
    .replace(/Bearer\s+[A-Za-z0-9\-_.]+/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_KEY]')
    .replace(/postgresql:\/\/[^\s]+/gi, '[REDACTED_DB_URL]')
    .replace(/rzp_(live|test)_[A-Za-z0-9]+/gi, '[REDACTED_KEY]');
}

export function detectSupportLanguage(text: string): SupportLang {
  if (/[\u0900-\u097F]/.test(text || '')) return 'hi';
  const hinglishHits =
    (text || '')
      .toLowerCase()
      .match(/\b(mera|meri|mere|nahi|nhi|kaise|kya|kyu|kyon|kab|kaha|paise|kat|gaya|ho|raha|rahi|karo|batao|dikkat|samasya|madad|chahiye|hai|hain|lekin|par|bhai)\b/g) ?? [];
  return hinglishHits.length >= 1 ? 'hinglish' : 'en';
}

export function classifyIntent(text: string): { category: TicketCategory; priority: TicketPriority } {
  const low = (text || '').toLowerCase();
  if (/(payment|razorpay|paisa|paise|refund|charged|deducted|billing|invoice|kat gaya)/.test(low)) {
    return { category: 'Payment', priority: /refund|deducted|kat/.test(low) ? 'High' : 'Normal' };
  }
  if (/(subscription|plan|trial|upgrade|renew|expired|expire)/.test(low)) {
    return { category: 'Subscription', priority: 'Normal' };
  }
  if (/(pdf|parse|parsing|extract|conditions|boq|atc|parent bid|blank|0 bytes)/.test(low)) {
    return { category: 'PDF Parsing', priority: 'Normal' };
  }
  if (/(otp|login|sign in|signin|logout|session|401|unauthorized|token)/.test(low)) {
    return { category: 'Login / OTP', priority: 'High' };
  }
  if (/(match|score|eligibility|eligible|turnover|experience|fetch)/.test(low)) {
    return { category: 'Tender Matching', priority: 'Normal' };
  }
  if (/(gem|tender|corrigendum|bid|ra )/.test(low)) {
    return { category: 'GeM Tender', priority: 'Normal' };
  }
  if (/(profile|udyam|gst|pan|business|document|vault)/.test(low)) {
    return { category: 'Business Profile', priority: 'Normal' };
  }
  if (/(notification|push|alert|fcm)/.test(low)) {
    return { category: 'Notifications', priority: 'Low' };
  }
  if (/(crash|error|bug|broken|slow|hang|not working|nahi chal)/.test(low)) {
    return { category: 'Technical Issue', priority: 'High' };
  }
  return { category: 'Other', priority: 'Normal' };
}

export async function retrieveRelevantKb(db: DbClient, query: string): Promise<KnowledgeArticle[]> {
  const q = (query || '').toLowerCase();
  let dbArticles: KnowledgeArticle[] = [];
  try {
    const res = await db.query<KnowledgeArticle>(
      `select id, category, title_hi, title_en, content_hi, content_en, keywords, source_ref
       from public.support_knowledge_articles
       where status = 'published'
       limit 50`,
    );
    dbArticles = res.rows ?? [];
  } catch {
    dbArticles = [];
  }

  const all = [...dbArticles, ...BUILTIN_KB];
  const scored = all
    .map((art) => {
      const hits = (art.keywords ?? []).filter((kw) => q.includes(kw.toLowerCase())).length;
      return { art, hits };
    })
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits);

  return (scored.length ? scored.map((s) => s.art) : BUILTIN_KB).slice(0, 3);
}

async function runAutomatedDiagnostics(
  db: DbClient,
  userId: string,
  userMessage: string,
  category: TicketCategory,
): Promise<string | null> {
  const parts: string[] = [];

  // A. Tender / PDF Parsing diagnostic if a GeM Bid/RA number is mentioned
  const gemMatch = userMessage.match(/\b(GEM\/\d{4}\/[BR]\/\d+)\b/i);
  if (gemMatch) {
    const extId = gemMatch[1].toUpperCase();
    try {
      const tRes = await db.query<{
        external_id: string;
        extraction_status: string | null;
        est_value: number | null;
        emd: number | null;
        experience_req_years: number | null;
        mse_exemption: boolean | null;
        extraction_meta: Record<string, unknown> | null;
      }>(
        `select external_id, extraction_status, est_value, emd, experience_req_years, mse_exemption, extraction_meta
         from public.tenders where upper(external_id) = $1 limit 1`,
        [extId],
      );
      const t = tRes.rows[0];
      if (!t) {
        parts.push(`Tender ${extId} is not yet cached in database; user can open tender details or retry PDF extraction.`);
      } else {
        const meta = t.extraction_meta ?? {};
        parts.push(
          `Tender ${t.external_id}: extraction_status=${t.extraction_status ?? 'pending'}, ` +
            `from_parent_bid=${Boolean(meta.from_parent_bid)}, parent_bid=${meta.parent_bid_number ?? 'none'}, ` +
            `exp_years=${t.experience_req_years ?? 'not_specified'}, mse_exemption=${t.mse_exemption ?? 'not_specified'}, ` +
            `est_value=${t.est_value ?? 'not_specified'}, emd=${t.emd ?? 'not_specified'}` +
            (meta.gemini_error ? `, note=${sanitizeTextForUser(String(meta.gemini_error))}` : ''),
        );
      }
    } catch {
      /* ignore DB read error */
    }
  } else if (category === 'PDF Parsing') {
    parts.push('No GeM Bid/RA number provided yet; ask user for the Bid/RA number (e.g. GEM/2026/R/779319) to diagnose PDF status.');
  }

  // B. Subscription / Payment diagnostic
  if (category === 'Payment' || category === 'Subscription') {
    try {
      const subRes = await db.query<{
        tier: string;
        status: string;
        plan_code: string | null;
        current_period_end: string;
      }>(
        `select tier, status, plan_code, current_period_end
         from public.subscriptions where profile_id = $1
         order by current_period_end desc limit 1`,
        [userId],
      );
      const s = subRes.rows[0];
      if (!s) {
        parts.push('Verified subscription record: No subscription found for this account yet.');
      } else {
        parts.push(
          `Verified subscription record: tier=${s.tier}, status=${s.status}, plan=${s.plan_code ?? 'trial'}, valid_till=${s.current_period_end}`,
        );
      }
    } catch {
      /* ignore */
    }
  }

  // C. Business Profile completeness diagnostic
  if (category === 'Tender Matching' || category === 'Business Profile') {
    try {
      const bRes = await db.query<{
        name: string;
        keywords: string[] | null;
        turnover_lakh: number | null;
        experience_years: number | null;
      }>(
        `select name, keywords, turnover_lakh, experience_years
         from public.businesses where active = true and (owner_id = $1 or user_id = $1)
         order by created_at asc limit 1`,
        [userId],
      );
      const b = bRes.rows[0];
      if (!b) {
        parts.push('Business profile check: No active business profile found; user should add their Business Profile first.');
      } else {
        parts.push(
          `Business "${b.name}": keywords=${b.keywords?.length ?? 0}, turnover_lakh=${b.turnover_lakh ?? 'missing'}, experience_years=${b.experience_years ?? 'missing'}.`,
        );
      }
    } catch {
      /* ignore */
    }
  }

  return parts.length ? sanitizeTextForUser(parts.join(' | ')) : null;
}

export async function generateSupportReply(
  db: DbClient,
  opts: {
    userId: string;
    message: string;
    history?: Array<{ sender_type: string; message: string }>;
    geminiRunner?: typeof geminiJson;
  },
): Promise<AiSupportOutput> {
  const userText = (opts.message || '').trim().slice(0, 2000);
  const language = detectSupportLanguage(userText);

  if (isPromptInjectionAttempt(userText)) {
    return {
      reply:
        language === 'en'
          ? 'I am the TenderNinja AI Support Assistant. I cannot share internal system prompts, API keys, credentials, or private database data. Please tell me how I can help with your TenderNinja account or tenders.'
          : 'Main TenderNinja AI Support Assistant hoon. Main internal system details, API keys, passwords ya kisi aur user ka data share nahi kar sakta. Kripya apni TenderNinja app ya tender se judi samasya batayein.',
      language,
      category: 'Other',
      priority: 'Normal',
      confidence: 'high',
      should_offer_ticket: false,
      needs_human_escalation: false,
      suggested_subject: 'General Support Query',
      used_fallback: true,
      diagnostic_summary: 'Blocked prompt-injection / secret-disclosure attempt.',
      sources: [],
    };
  }

  const { category, priority } = classifyIntent(userText);
  const kbArticles = await retrieveRelevantKb(db, userText);
  const diagnostic = await runAutomatedDiagnostics(db, opts.userId, userText, category);
  const sources = kbArticles.map((a) => a.source_ref);

  const systemPrompt = [
    'You are the official TenderNinja AI Support Assistant.',
    'Always be transparent that you are an AI assistant. Never pretend to be a human executive.',
    `Reply in ${language === 'hi' ? 'Hindi (Devanagari)' : language === 'hinglish' ? 'clear Hinglish' : 'clear English'}.`,
    'ONLY use facts from the provided Knowledge Base articles and Verified Backend Diagnostics.',
    'NEVER invent prices, refund approvals, payment confirmations, tender values, or ticket IDs.',
    'NEVER ask users for OTP, password, CVV, UPI PIN, card numbers, or API keys.',
    'If the issue is a payment discrepancy, unresolved technical failure, or needs human review, set should_offer_ticket=true.',
    'Return strict JSON: {"reply":"string","confidence":"high|medium|low","should_offer_ticket":boolean,"needs_human_escalation":boolean,"suggested_subject":"string"}',
  ].join('\n');

  const promptContext = {
    user_message: userText,
    detected_category: category,
    verified_diagnostics: diagnostic,
    knowledge_base: kbArticles.map((k) => ({
      category: k.category,
      title: language === 'en' ? k.title_en : k.title_hi,
      content: language === 'en' ? k.content_en : k.content_hi,
      source: k.source_ref,
    })),
    recent_history: (opts.history ?? []).slice(-6).map((h) => ({ role: h.sender_type, text: h.message.slice(0, 400) })),
  };

  const runner = opts.geminiRunner ?? geminiJson;
  if (hasAiKey() || opts.geminiRunner) {
    try {
      const aiRes = await Promise.race([
        runner<{
          reply?: string;
          confidence?: 'high' | 'medium' | 'low';
          should_offer_ticket?: boolean;
          needs_human_escalation?: boolean;
          suggested_subject?: string;
        }>(systemPrompt, promptContext, { maxTokens: 900, model: env.GEMINI_MODEL }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Gemini timeout')), 15_000)),
      ]);

      const replyText = sanitizeTextForUser(String(aiRes?.reply || '').trim());
      if (replyText) {
        const forceTicket = category === 'Payment' || aiRes.confidence === 'low' || Boolean(aiRes.needs_human_escalation);
        return {
          reply: replyText,
          language,
          category,
          priority,
          confidence: aiRes.confidence ?? 'medium',
          should_offer_ticket: Boolean(aiRes.should_offer_ticket || forceTicket),
          needs_human_escalation: Boolean(aiRes.needs_human_escalation),
          suggested_subject: String(aiRes.suggested_subject || `${category} Support`).slice(0, 120),
          used_fallback: false,
          diagnostic_summary: diagnostic,
          sources,
        };
      }
    } catch {
      // Fall through cleanly to deterministic FAQ + diagnostic fallback
    }
  }

  // Deterministic FAQ + diagnostic fallback when Gemini is unavailable/timed out
  const topKb = kbArticles[0];
  const kbText = language === 'en' ? topKb.content_en : topKb.content_hi;
  const fallbackNotice =
    language === 'en'
      ? 'Here is verified guidance based on TenderNinja documentation'
      : 'TenderNinja documentation aur account check ke basis par jaankari';
  const diagLine = diagnostic ? `\n\n🔍 Check Result: ${diagnostic}` : '';
  const ticketHint =
    language === 'en'
      ? '\n\nIf this does not solve your issue, you can create a Support Ticket or tap "Talk to Human Support".'
      : '\n\nAgar problem solve na ho to aap yahin se Support Ticket bana sakte hain ya "Talk to Human Support" par click kar sakte hain.';

  return {
    reply: `${fallbackNotice}:\n\n${kbText}${diagLine}${ticketHint}`,
    language,
    category,
    priority,
    confidence: diagnostic ? 'medium' : 'low',
    should_offer_ticket: true,
    needs_human_escalation: category === 'Payment',
    suggested_subject: `${category} Support`,
    used_fallback: true,
    diagnostic_summary: diagnostic,
    sources,
  };
}
