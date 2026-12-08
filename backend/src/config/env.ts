import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:8081'),

  DATABASE_URL: z.string().default(''),
  SUPABASE_URL: z.string().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().default(''),

  JWT_ACCESS_SECRET: z.string().min(16).default('dev-access-secret-change-in-prod-123456'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev-refresh-secret-change-in-prod-123456'),
  ADMIN_LOGIN_SECRET: z.string().min(16).default('dev-admin-login-secret-change-in-prod-123456'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(30),

  MSG91_AUTH_KEY: z.string().default(''),
  MSG91_OTP_TEMPLATE_ID: z.string().default(''),
  MSG91_SENDER_ID: z.string().default('TDNINJ'),
  OTP_SECRET: z.string().min(8).default('dev-otp-hmac-secret-change-in-prod'),

  OPENAI_API_KEY: z.string().default(''),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),
  GEMINI_API_KEY: z.string().default(''),
  GEMINI_MODEL: z.string().default('gemini-3.8-flash'),
  GEMINI_PDF_MODEL: z.string().default('gemini-3.8-flash'),
  GEMINI_MATCH_MODEL: z.string().default('gemini-3.8-flash'),

  FCM_PROJECT_ID: z.string().default(''),
  FCM_CLIENT_EMAIL: z.string().default(''),
  FCM_PRIVATE_KEY: z.string().default(''),

  RAZORPAY_KEY_ID: z.string().default(''),
  RAZORPAY_KEY_SECRET: z.string().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().default(''),
  RAZORPAY_PAYMENT_URL: z.string().default(''),
  RZ_MONTHLY_COUNT: z.coerce.number().default(60),
  RZ_YEARLY_COUNT: z.coerce.number().default(5),

  // 3 Plans Price (INR) editable from .env
  PLAN_1_PRICE_INR: z.coerce.number().default(299),
  PLAN_2_PRICE_INR: z.coerce.number().default(799),
  PLAN_3_PRICE_INR: z.coerce.number().default(1999),

  ENABLE_CRON: z.string().default('true'),
  // When true (or auto-detected on Render without Indian proxy/reader), backend serves only DB/Supabase cache and never hits GeM directly
  DISABLE_REMOTE_GEM_FETCH: z.string().default(''),
  SCRAPER_URL: z.string().default('http://127.0.0.1:8000'),
  SCRAPER_API_KEY: z.string().default(''),
  // gem_bid_reader (reads GeM bid PDFs); defaults to <repo>/gem_bid_reader and its .venv
  BID_READER_DIR: z.string().default(''),
  BID_READER_PYTHON: z.string().default(''),
  // Optional remote gem_bid_reader HTTP service (hosted on an Indian IP) & optional Indian proxy URL
  BID_READER_URL: z.string().default(''),
  BID_READER_API_KEY: z.string().default(''),
  GEM_PROXY_URL: z.string().default(''),
  ENRICH_BATCH: z.coerce.number().default(100),
  // GeM bid PDFs are kept after the first download: Supabase Storage bucket, or this folder if Supabase is not set
  PDF_CACHE_BUCKET: z.string().default('tender-pdfs'),
  PDF_CACHE_DIR: z.string().default(''),
  // GeM tender listings are fetched once a day at this India time (HH:MM)
  GEM_DAILY_FETCH_TIME: z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/).default('06:00'),
});

export type Env = z.infer<typeof envSchema>;
export const env: Env = envSchema.parse(process.env);

export function hasAiKey(): boolean {
  return Boolean(env.OPENAI_API_KEY.trim() || env.GEMINI_API_KEY.trim());
}

/** True when this host (e.g. Render US IP without proxy/remote reader) must not call GeM directly. */
export function isRemoteGemFetchDisabled(): boolean {
  const flag = env.DISABLE_REMOTE_GEM_FETCH.trim().toLowerCase();
  if (flag === 'true' || flag === '1') return true;
  if (flag === 'false' || flag === '0') return false;
  return process.env.RENDER === 'true' && !env.GEM_PROXY_URL.trim() && !env.BID_READER_URL.trim();
}

export interface EnvPlan {
  code: string;
  tier: string;
  name_hi: string;
  name_en: string;
  price_inr: number;
  billing: string;
  client_limit: number;
  keyword_limit: number;
  feat_summary: boolean;
  feat_score: boolean;
  feat_corrigendum: boolean;
  badge: string;
  sort: number;
}

function readLiveEnvNumber(key: string, fallback: number): number {
  try {
    const envPath = path.resolve(process.cwd(), '.env');
    if (existsSync(envPath)) {
      const parsed = dotenv.parse(readFileSync(envPath, 'utf8'));
      if (parsed[key] !== undefined && parsed[key] !== '') {
        const n = Number(parsed[key]);
        if (Number.isFinite(n)) return n;
      }
    }
  } catch {
    // ignore file read errors and fall back to process.env
  }
  const n = Number(process.env[key]);
  return Number.isFinite(n) && process.env[key] ? n : fallback;
}

export function getEnvPlans(): EnvPlan[] {
  return [
    {
      code: 'basic_m',
      tier: 'basic',
      name_hi: 'स्टार्टर',
      name_en: 'Starter',
      price_inr: readLiveEnvNumber('PLAN_1_PRICE_INR', env.PLAN_1_PRICE_INR),
      billing: 'monthly',
      client_limit: 1,
      keyword_limit: 5,
      feat_summary: true,
      feat_score: false,
      feat_corrigendum: false,
      badge: '',
      sort: 1,
    },
    {
      code: 'pro_m',
      tier: 'pro',
      name_hi: 'प्रो ग्रोथ',
      name_en: 'Pro Growth',
      price_inr: readLiveEnvNumber('PLAN_2_PRICE_INR', env.PLAN_2_PRICE_INR),
      billing: 'monthly',
      client_limit: 3,
      keyword_limit: 15,
      feat_summary: true,
      feat_score: true,
      feat_corrigendum: true,
      badge: 'MOST POPULAR',
      sort: 2,
    },
    {
      code: 'cons_m',
      tier: 'consultant',
      name_hi: 'कंसल्टेंट प्रो',
      name_en: 'Consultant Pro',
      price_inr: readLiveEnvNumber('PLAN_3_PRICE_INR', env.PLAN_3_PRICE_INR),
      billing: 'monthly',
      client_limit: 10,
      keyword_limit: 25,
      feat_summary: true,
      feat_score: true,
      feat_corrigendum: true,
      badge: 'BEST VALUE',
      sort: 3,
    },
  ];
}
