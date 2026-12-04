import { createHash, randomBytes } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { SignJWT, jwtVerify } from 'jose';
import { env } from '../config/env.js';

export type AppRole = 'msme' | 'consultant' | 'admin';

export interface AuthUser {
  id: string;
  role: AppRole;
  sessionId: string;
}

export type SupabaseTokenVerifier = (token: string) => Promise<AuthUser | null>;
let customSupabaseVerifier: SupabaseTokenVerifier | null = null;

export function setSupabaseTokenVerifierForTest(verifier: SupabaseTokenVerifier | null) {
  customSupabaseVerifier = verifier;
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser;
  }
}

const accessSecret = () => new TextEncoder().encode(env.JWT_ACCESS_SECRET);

export async function signAccessToken(user: AuthUser): Promise<string> {
  return new SignJWT({ role: user.role, sid: user.sessionId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${env.ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(accessSecret());
}

export async function verifyAccessToken(token: string): Promise<AuthUser> {
  const { payload } = await jwtVerify(token, accessSecret());
  if (!payload.sub || typeof payload.role !== 'string' || typeof payload.sid !== 'string') {
    throw new Error('Invalid token claims');
  }
  return {
    id: payload.sub,
    role: payload.role as AppRole,
    sessionId: payload.sid,
  };
}

export function generateRefreshToken(): string {
  return randomBytes(48).toString('base64url');
}

export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export async function verifySupabaseAccessToken(token: string): Promise<AuthUser | null> {
  if (customSupabaseVerifier) {
    return customSupabaseVerifier(token);
  }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  let origin: string;
  try {
    origin = new URL(env.SUPABASE_URL).origin;
  } catch {
    return null;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${origin}/auth/v1/user`, {
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${token}`,
      },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const user = (await res.json()) as { id?: string; role?: string; app_metadata?: { role?: string } };
    if (!user?.id) return null;
    const rawRole = user.app_metadata?.role;
    const role: AppRole = rawRole === 'admin' || rawRole === 'consultant' ? rawRole : 'msme';
    return { id: user.id, role, sessionId: 'supabase' };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return reply.code(401).send({ error: 'Unauthorized: missing bearer token' });
  }
  const token = header.slice(7).trim();
  if (!token) {
    return reply.code(401).send({ error: 'Unauthorized: missing bearer token' });
  }
  try {
    req.authUser = await verifyAccessToken(token);
    return;
  } catch {
    const supaUser = await verifySupabaseAccessToken(token);
    if (supaUser) {
      req.authUser = supaUser;
      return;
    }
    return reply.code(401).send({ error: 'Unauthorized: invalid or expired token' });
  }
}

export async function requireAdmin(req: FastifyRequest, reply: FastifyReply) {
  await requireAuth(req, reply);
  if (reply.sent) return;
  if (req.authUser?.role !== 'admin') {
    return reply.code(403).send({ error: 'Forbidden: admin access required' });
  }
}
