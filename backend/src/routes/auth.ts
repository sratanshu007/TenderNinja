import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../config/env.js';
import type { DbClient } from '../db/pool.js';
import { getKeywordPolicy } from '../services/billing/keywordPolicy.js';
import {
  generateRefreshToken,
  hashToken,
  requireAuth,
  signAccessToken,
  type AppRole,
} from '../middleware/auth.js';
import {
  generateOtp,
  hashOtp,
  normalizeIndianPhone,
  sendMsg91Otp,
  verifyOtpHash,
} from '../services/otp/msg91.js';

const OTP_TTL_SECONDS = 300; // 5 min
const RESEND_COOLDOWN_SECONDS = 30;
const MAX_OTP_ATTEMPTS = 5;

const sendOtpSchema = z.object({
  phone: z.string().min(10).max(16),
});

const verifyOtpSchema = z.object({
  phone: z.string().min(10).max(16),
  otp: z.string().regex(/^\d{6}$/),
  device_info: z.string().max(200).optional(),
});

const refreshSchema = z.object({
  refresh_token: z.string().min(20),
});

const profileUpdateSchema = z.object({
  role: z.enum(['msme', 'consultant']).optional(),
  full_name: z.string().min(1).max(120).nullable().optional(),
  language: z.string().min(2).max(10).optional(),
  onboarded: z.boolean().optional(),
  firm_name: z.string().max(160).nullable().optional(),
  firm_phone: z.string().max(20).nullable().optional(),
  firm_email: z.string().max(160).nullable().optional(),
  firm_city: z.string().max(80).nullable().optional(),
  firm_gstin: z.string().max(20).nullable().optional(),
});

const adminSessionSchema = z.object({
  email: z.string().email(),
  secret: z.string().min(16),
});

export function registerAuthRoutes(app: FastifyInstance, db: DbClient) {
  // Server-to-server Admin session issuance (verified by web/.env ADMIN_EMAIL + ADMIN_PASSWORD)
  app.post(
    '/api/auth/admin-session',
    { config: { rateLimit: { max: 10, timeWindow: '5 minutes' } } },
    async (req, reply) => {
      const parsed = adminSessionSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Invalid admin session payload' });
      }
      if (env.NODE_ENV === 'production' && env.ADMIN_LOGIN_SECRET.startsWith('dev-')) {
        return reply.code(503).send({ error: 'ADMIN_LOGIN_SECRET not configured for production' });
      }
      const a = Buffer.from(parsed.data.secret);
      const b = Buffer.from(env.ADMIN_LOGIN_SECRET);
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        return reply.code(401).send({ error: 'Unauthorized' });
      }

      const existing = await db.query<{
        id: string;
        role: AppRole;
        full_name: string | null;
        phone: string | null;
        language: string;
        onboarded: boolean;
      }>(
        `select id, role, full_name, phone, language, onboarded
         from public.profiles where role = 'admin' order by created_at asc limit 1`,
      );

      let profile = existing.rows[0];
      if (!profile) {
        const created = await db.query<typeof profile>(
          `insert into public.profiles (id, role, full_name, firm_email, language, onboarded)
           values ($1, 'admin', 'TenderNinja Admin', $2, 'en', true)
           returning id, role, full_name, phone, language, onboarded`,
          [randomUUID(), parsed.data.email],
        );
        profile = created.rows[0];
      }

      const rawRefresh = generateRefreshToken();
      const refreshHash = hashToken(rawRefresh);
      const refreshExpires = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400_000).toISOString();

      const sessionRes = await db.query<{ id: string }>(
        `insert into public.user_sessions (profile_id, refresh_token_hash, device_info, expires_at)
         values ($1, $2, $3, $4)
         returning id`,
        [profile.id, refreshHash, 'web-admin', refreshExpires],
      );

      const accessToken = await signAccessToken({
        id: profile.id,
        role: 'admin',
        sessionId: sessionRes.rows[0].id,
      });

      return reply.send({
        access_token: accessToken,
        refresh_token: rawRefresh,
        expires_in: env.ACCESS_TOKEN_TTL_SECONDS,
        user: profile,
      });
    },
  );
  // A. Send OTP via MSG91
  app.post(
    '/api/auth/send-otp',
    { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const parsed = sendOtpSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Invalid phone number format' });
      }

      let phone: string;
      try {
        phone = normalizeIndianPhone(parsed.data.phone);
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }

      const recent = await db.query<{ id: string; last_sent_at: string; resend_count: number }>(
        `select id, last_sent_at, resend_count from public.otp_challenges
         where phone = $1 and verified_at is null and expires_at > now()
         order by created_at desc limit 1`,
        [phone],
      );

      if (recent.rows[0]) {
        const elapsed = (Date.now() - new Date(recent.rows[0].last_sent_at).getTime()) / 1000;
        if (elapsed < RESEND_COOLDOWN_SECONDS) {
          return reply.code(429).send({
            error: `Please wait ${Math.ceil(RESEND_COOLDOWN_SECONDS - elapsed)}s before requesting a new OTP`,
          });
        }
      }

      const otp = generateOtp();
      const otpHash = hashOtp(phone, otp);
      const expiresAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000).toISOString();

      await db.query(
        `insert into public.otp_challenges (phone, otp_hash, expires_at)
         values ($1, $2, $3)`,
        [phone, otpHash, expiresAt],
      );

      const delivery = await sendMsg91Otp(phone, otp);
      if (!delivery.ok) {
        return reply.code(502).send({ error: delivery.error || 'Failed to send OTP' });
      }

      return reply.send({
        ok: true,
        phone,
        expires_in: OTP_TTL_SECONDS,
        dev_mode: delivery.devMode,
        ...(delivery.devMode && env.NODE_ENV !== 'production' ? { dev_otp: otp } : {}),
      });
    },
  );

  // B. Verify OTP and issue JWT + rotating refresh token
  app.post(
    '/api/auth/verify-otp',
    { config: { rateLimit: { max: 10, timeWindow: '5 minutes' } } },
    async (req, reply) => {
      const parsed = verifyOtpSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Invalid phone or 6-digit OTP' });
      }

      let phone: string;
      try {
        phone = normalizeIndianPhone(parsed.data.phone);
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }

      const challengeRes = await db.query<{
        id: string;
        otp_hash: string;
        expires_at: string;
        attempts: number;
      }>(
        `select id, otp_hash, expires_at, attempts
         from public.otp_challenges
         where phone = $1 and verified_at is null
         order by created_at desc limit 1`,
        [phone],
      );

      const challenge = challengeRes.rows[0];
      const devBypassAllowed =
        env.NODE_ENV !== 'production' && !env.MSG91_AUTH_KEY && parsed.data.otp === '123456';

      if (!devBypassAllowed) {
        if (!challenge) {
          return reply.code(400).send({ error: 'No active OTP found. Request a new OTP.' });
        }
        if (new Date(challenge.expires_at).getTime() <= Date.now()) {
          return reply.code(400).send({ error: 'OTP expired. Request a new OTP.' });
        }
        if (challenge.attempts >= MAX_OTP_ATTEMPTS) {
          return reply.code(429).send({ error: 'Too many invalid attempts. Request a new OTP.' });
        }

        const matches = verifyOtpHash(phone, parsed.data.otp, challenge.otp_hash);
        if (!matches) {
          await db.query(
            `update public.otp_challenges set attempts = attempts + 1 where id = $1`,
            [challenge.id],
          );
          return reply.code(401).send({ error: 'Invalid OTP' });
        }

        await db.query(
          `update public.otp_challenges set verified_at = now() where id = $1`,
          [challenge.id],
        );
      }

      // Find or create profile without duplicating same phone number
      const existing = await db.query<{
        id: string;
        role: AppRole;
        full_name: string | null;
        phone: string;
        language: string;
        onboarded: boolean;
      }>(
        `select id, role, full_name, phone, language, onboarded
         from public.profiles where phone = $1 limit 1`,
        [phone],
      );

      let profile = existing.rows[0];
      if (!profile) {
        const created = await db.query<typeof profile>(
          `insert into public.profiles (id, phone, role, language, onboarded)
           values ($1, $2, 'msme', 'hi', false)
           returning id, role, full_name, phone, language, onboarded`,
          [randomUUID(), phone],
        );
        profile = created.rows[0];

        // Start 3-day trial subscription for new user
        await db.query(
          `insert into public.subscriptions (profile_id, tier, status, current_period_end, client_limit)
           values ($1, 'trial', 'trialing', now() + interval '3 days', 1)`,
          [profile.id],
        );
      }

      const rawRefresh = generateRefreshToken();
      const refreshHash = hashToken(rawRefresh);
      const refreshExpires = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400_000).toISOString();

      const sessionRes = await db.query<{ id: string }>(
        `insert into public.user_sessions (profile_id, refresh_token_hash, device_info, expires_at)
         values ($1, $2, $3, $4)
         returning id`,
        [profile.id, refreshHash, parsed.data.device_info ?? null, refreshExpires],
      );

      const accessToken = await signAccessToken({
        id: profile.id,
        role: profile.role,
        sessionId: sessionRes.rows[0].id,
      });

      return reply.send({
        access_token: accessToken,
        refresh_token: rawRefresh,
        expires_in: env.ACCESS_TOKEN_TTL_SECONDS,
        user: profile,
      });
    },
  );

  // C. Refresh session (rotating refresh tokens + reuse detection)
  app.post('/api/auth/refresh', async (req, reply) => {
    const parsed = refreshSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid refresh token payload' });
    }

    const oldHash = hashToken(parsed.data.refresh_token);
    const res = await db.query<{
      id: string;
      profile_id: string;
      role: AppRole;
      expires_at: string;
      revoked_at: string | null;
    }>(
      `select s.id, s.profile_id, p.role, s.expires_at, s.revoked_at
       from public.user_sessions s
       join public.profiles p on p.id = s.profile_id
       where s.refresh_token_hash = $1
       limit 1`,
      [oldHash],
    );

    const session = res.rows[0];
    if (!session) {
      return reply.code(401).send({ error: 'Invalid refresh token' });
    }

    // Reuse detection: if a revoked token is re-presented, revoke all sessions for user
    if (session.revoked_at) {
      await db.query(
        `update public.user_sessions set revoked_at = now() where profile_id = $1 and revoked_at is null`,
        [session.profile_id],
      );
      return reply.code(401).send({ error: 'Session revoked due to token reuse' });
    }

    if (new Date(session.expires_at).getTime() <= Date.now()) {
      return reply.code(401).send({ error: 'Refresh token expired' });
    }

    const nextRefresh = generateRefreshToken();
    const nextHash = hashToken(nextRefresh);
    const nextExpires = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400_000).toISOString();

    await db.query(
      `update public.user_sessions set revoked_at = now() where id = $1`,
      [session.id],
    );

    const nextSession = await db.query<{ id: string }>(
      `insert into public.user_sessions (profile_id, refresh_token_hash, expires_at)
       values ($1, $2, $3)
       returning id`,
      [session.profile_id, nextHash, nextExpires],
    );

    const accessToken = await signAccessToken({
      id: session.profile_id,
      role: session.role,
      sessionId: nextSession.rows[0].id,
    });

    return reply.send({
      access_token: accessToken,
      refresh_token: nextRefresh,
      expires_in: env.ACCESS_TOKEN_TTL_SECONDS,
    });
  });

  // D. Logout & session revocation
  app.post('/api/auth/logout', { preHandler: requireAuth }, async (req, reply) => {
    const allDevices = Boolean((req.body as { all_devices?: boolean } | undefined)?.all_devices);
    if (allDevices) {
      await db.query(
        `update public.user_sessions set revoked_at = now() where profile_id = $1 and revoked_at is null`,
        [req.authUser!.id],
      );
    } else {
      await db.query(
        `update public.user_sessions set revoked_at = now() where id = $1`,
        [req.authUser!.sessionId],
      );
    }
    return reply.send({ ok: true });
  });

  // E. Current user profile + computed subscription features
  app.get('/api/auth/me', { preHandler: requireAuth }, async (req, reply) => {
    const [res, subRes] = await Promise.all([
      db.query(
        `select id, role, full_name, phone, language, onboarded, created_at
         from public.profiles where id = $1 limit 1`,
        [req.authUser!.id],
      ),
      db.query<{
        tier: string;
        status: string;
        current_period_end: string;
        client_limit: number;
      }>(
        `select tier, status, current_period_end, client_limit
         from public.subscriptions
         where profile_id = $1
         order by current_period_end desc
         limit 1`,
        [req.authUser!.id],
      ),
    ]);
    const user = res.rows[0] as { id: string; role: string } | undefined;
    if (!user) {
      return reply.code(404).send({ error: 'Profile not found' });
    }
    const sub = subRes.rows[0];
    const endsAt = sub?.current_period_end ?? null;
    const isCurrent = Boolean(
      sub &&
        ['active', 'trialing'].includes(sub.status) &&
        new Date(sub.current_period_end).getTime() > Date.now(),
    );
    const tier = sub?.tier || 'trial';
    const keywordPolicy = await getKeywordPolicy(db, req.authUser!.id);
    const features = {
      active: isCurrent,
      tier,
      status: sub?.status || 'expired',
      keyword_limit: keywordPolicy.limit,
      // Free trial: how many one-keyword swaps are left (null = unlimited on paid plans)
      keyword_changes_left: keywordPolicy.changesLeft,
      client_limit: sub?.client_limit ?? (user.role === 'consultant' ? 10 : 1),
      summary: isCurrent,
      score: isCurrent,
      corrigendum: isCurrent,
      ends_at: endsAt,
    };
    return reply.send({ user, features });
  });

  // F. Profile update (restricted fields)
  app.put('/api/auth/profile', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = profileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid profile update payload' });
    }
    const {
      role,
      full_name,
      language,
      onboarded,
      firm_name,
      firm_phone,
      firm_email,
      firm_city,
      firm_gstin,
    } = parsed.data;
    const res = await db.query(
      `update public.profiles
       set role = coalesce($2, role),
           full_name = coalesce($3, full_name),
           language = coalesce($4, language),
           onboarded = coalesce($5, onboarded),
           firm_name = coalesce($6, firm_name),
           firm_phone = coalesce($7, firm_phone),
           firm_email = coalesce($8, firm_email),
           firm_city = coalesce($9, firm_city),
           firm_gstin = coalesce($10, firm_gstin)
       where id = $1
       returning id, role, full_name, phone, language, onboarded,
                 firm_name, firm_phone, firm_email, firm_city, firm_gstin`,
      [
        req.authUser!.id,
        role ?? null,
        full_name ?? null,
        language ?? null,
        onboarded ?? null,
        firm_name ?? null,
        firm_phone ?? null,
        firm_email ?? null,
        firm_city ?? null,
        firm_gstin ?? null,
      ],
    );
    return reply.send({ user: res.rows[0] });
  });
}
