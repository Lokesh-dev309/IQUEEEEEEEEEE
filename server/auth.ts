import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { getDb, type ProfileRecord } from './store.ts';
import {
  isSupabaseEnabled,
  hasServiceRoleKey,
  getSupabaseAnon,
  getSupabaseAdmin,
  getSupabaseAsUser,
  isMissingTableError,
} from './supabase.ts';

// Ephemeral in-memory fallback when SESSION_SECRET env var is unset
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length > 0
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function verifyEnvAdminPasscode(input: string): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (!envPass) return false;
  const a = Buffer.from(input, 'utf8');
  const b = Buffer.from(envPass, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function signSessionToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ sub: userId, exp: Date.now() + SESSION_TTL_MS }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): string | null {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (!parsed.sub || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed.sub;
  } catch {
    return null;
  }
}

export function signFileAccessToken(kind: 'resume' | 'screenshot', id: string, ttlSeconds = 300): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const message = `${kind}:${id}:${exp}`;
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(message).digest('hex');
  return `kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}&exp=${exp}&sig=${sig}`;
}

export function verifyFileAccessToken(kind: string, id: string, expStr: string, sig: string): boolean {
  if ((kind !== 'resume' && kind !== 'screenshot') || !id || !expStr || !sig) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const message = `${kind}:${id}:${exp}`;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(message).digest('hex');
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface AuthedRequest extends Request {
  user?: ProfileRecord;
  accessToken?: string;
  authMode?: 'supabase' | 'local';
}

export async function loadOrCreateSupabaseProfile(
  authUser: { id: string; email?: string; user_metadata?: Record<string, unknown> },
  accessToken?: string
): Promise<ProfileRecord> {
  const client = hasServiceRoleKey()
    ? getSupabaseAdmin()
    : accessToken
    ? getSupabaseAsUser(accessToken)
    : getSupabaseAnon();

  const { data: existing, error: selectErr } = await client
    .from('profiles')
    .select('*')
    .eq('id', authUser.id)
    .maybeSingle();

  if (selectErr && isMissingTableError(selectErr)) {
    const err = new Error('Supabase tables not found yet. Run supabase/schema.sql in your Supabase SQL Editor first.');
    (err as Error & { status?: number }).status = 503;
    throw err;
  }

  if (existing) {
    return normalizeProfileRow(existing);
  }

  const email = (authUser.email || '').toLowerCase();
  const fullName =
    (typeof authUser.user_metadata?.full_name === 'string' && authUser.user_metadata.full_name.trim()) ||
    email.split('@')[0] ||
    'Student';

  const insertPayload = {
    id: authUser.id,
    email,
    full_name: fullName,
    role: 'user' as const,
    is_subscribed: false,
  };

  if (hasServiceRoleKey()) {
    const { data: created, error: insertErr } = await getSupabaseAdmin()
      .from('profiles')
      .upsert(insertPayload, { onConflict: 'id' })
      .select('*')
      .single();
    if (!insertErr && created) {
      return normalizeProfileRow(created);
    }
  }

  return normalizeProfileRow({
    ...insertPayload,
    phone: '',
    college: '',
    degree: '',
    grad_year: null,
    cgpa: null,
    skills: [],
    preferred_role: '',
    github_url: '',
    linkedin_url: '',
    portfolio_url: '',
    resume_path: '',
    subscription_expires_at: null,
    created_at: new Date().toISOString(),
  });
}

export function normalizeProfileRow(row: Record<string, unknown>): ProfileRecord {
  return {
    id: String(row.id ?? ''),
    full_name: String(row.full_name ?? ''),
    email: String(row.email ?? ''),
    phone: String(row.phone ?? ''),
    role: row.role === 'admin' ? 'admin' : 'user',
    college: String(row.college ?? ''),
    degree: String(row.degree ?? ''),
    grad_year: row.grad_year === null || row.grad_year === undefined ? null : Number(row.grad_year),
    cgpa: row.cgpa === null || row.cgpa === undefined ? null : Number(row.cgpa),
    skills: Array.isArray(row.skills) ? row.skills.map(String) : [],
    preferred_role: String(row.preferred_role ?? ''),
    github_url: String(row.github_url ?? ''),
    linkedin_url: String(row.linkedin_url ?? ''),
    portfolio_url: String(row.portfolio_url ?? ''),
    resume_path: String(row.resume_path ?? ''),
    is_subscribed: Boolean(row.is_subscribed),
    subscription_expires_at: row.subscription_expires_at ? String(row.subscription_expires_at) : null,
    password_hash: '',
    created_at: String(row.created_at ?? new Date().toISOString()),
  };
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();

  // Check local HMAC session token first (used for local mode or env ADMIN_PASSCODE login)
  const localUserId = verifySessionToken(token);
  if (localUserId) {
    if (localUserId.startsWith('env-admin:')) {
      const email = localUserId.slice('env-admin:'.length);
      req.user = {
        id: localUserId,
        full_name: 'Placement Admin',
        email,
        phone: '',
        role: 'admin',
        college: '',
        degree: '',
        grad_year: null,
        cgpa: null,
        skills: [],
        preferred_role: '',
        github_url: '',
        linkedin_url: '',
        portfolio_url: '',
        resume_path: '',
        is_subscribed: false,
        subscription_expires_at: null,
        password_hash: '',
        created_at: new Date().toISOString(),
      };
      req.authMode = 'local';
      req.accessToken = token;
      next();
      return;
    }

    const db = getDb();
    const user = db.profiles.find((p) => p.id === localUserId);
    if (user) {
      req.user = user;
      req.authMode = 'local';
      req.accessToken = token;
      next();
      return;
    }
  }

  if (isSupabaseEnabled()) {
    getSupabaseAnon()
      .auth.getUser(token)
      .then(async ({ data, error }) => {
        if (error || !data?.user) {
          res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
          return;
        }
        try {
          req.user = await loadOrCreateSupabaseProfile(data.user, token);
          req.accessToken = token;
          req.authMode = 'supabase';
          next();
        } catch (err) {
          const status = (err as { status?: number }).status || 500;
          res.status(status).json({ error: err instanceof Error ? err.message : 'Unable to load profile.' });
        }
      })
      .catch(() => {
        res.status(401).json({ error: 'Unable to verify session.' });
      });
    return;
  }

  res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    if (!req.user || req.user.role !== 'admin') {
      res.status(403).json({ error: 'Admin access required' });
      return;
    }
    next();
  });
}
