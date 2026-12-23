import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import QRCode from 'qrcode';
import { z } from 'zod';
import {
  getDb,
  saveDb,
  toPublicJob,
  toPublicProfile,
  isSubscriptionActive,
  ensureDirectories,
  sanitizeId,
  resolveSafePath,
  RESUMES_DIR,
  SCREENSHOTS_DIR,
  type ProfileRecord,
  type JobRecord,
  type SubscriptionRecord,
  type ApplicationRecord,
} from './store.ts';
import {
  hashPassword,
  verifyPassword,
  verifyEnvAdminPasscode,
  signSessionToken,
  signFileAccessToken,
  verifyFileAccessToken,
  requireAuth,
  requireAdmin,
  loadOrCreateSupabaseProfile,
  normalizeProfileRow,
  type AuthedRequest,
} from './auth.ts';
import {
  isSupabaseEnabled,
  hasServiceRoleKey,
  getSupabaseAnon,
  getSupabaseAdmin,
  getSupabaseAsUser,
  isMissingTableError,
  checkSupabaseHealth,
} from './supabase.ts';

const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2MB free-tier safe limit

const PLAN_CONFIG = {
  Monthly: { amount: 50, duration_days: 30 },
  Annual: { amount: 500, duration_days: 365 },
} as const;

const safeHttpUrl = z
  .string()
  .trim()
  .max(300)
  .refine(
    (val) => {
      if (!val) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'URL must start with http:// or https://' }
  );

function isPdfBuffer(buf: Buffer): boolean {
  return buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
}

function detectImageExtension(buf: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'webp';
  }
  return null;
}

function csvCell(value: unknown): string {
  const raw = String(value ?? '');
  const trimmedStart = raw.replace(/^\s+/, '');
  const neutralized = /^[=+\-@\t\r]/.test(trimmedStart) || /^[\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function calculateSkillMatch(userSkills: string[], requiredSkills: string[]): number {
  if (!requiredSkills.length) return 100;
  const userSet = new Set(userSkills.map((s) => s.trim().toLowerCase()));
  let matched = 0;
  for (const skill of requiredSkills) {
    if (userSet.has(skill.trim().toLowerCase())) matched += 1;
  }
  return Math.round((matched / requiredSkills.length) * 100);
}

function asyncHandler(fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void>) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function createRateLimiter(maxRequests: number, windowMs: number, keyFn?: (req: AuthedRequest) => string) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = keyFn ? keyFn(req) : req.ip || req.socket.remoteAddress || 'unknown';
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      if (hits.size > 5000) {
        for (const [k, v] of hits) {
          if (v.resetAt <= now) hits.delete(k);
        }
      }
      next();
      return;
    }
    if (entry.count >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    entry.count += 1;
    next();
  };
}

const authLimiter = createRateLimiter(25, 15 * 60 * 1000);
const subscriptionLimiter = createRateLimiter(
  10,
  60 * 60 * 1000,
  (req) => req.user?.id || req.ip || 'unknown'
);

function handleSupabaseError(err: { code?: string; message?: string } | null | undefined, res: Response, fallback: string) {
  if (isMissingTableError(err)) {
    res.status(503).json({
      error: 'Supabase tables not found yet. Run supabase/schema.sql in your Supabase SQL Editor first.',
      code: 'SUPABASE_SCHEMA_MISSING',
    });
    return;
  }
  if (err?.code === '22P02') {
    res.status(400).json({ error: 'Invalid record identifier.' });
    return;
  }
  if (err?.code === '42501' || Boolean(err?.message && /permission denied for table/i.test(err.message))) {
    res.status(403).json({
      error: `${err?.message || 'Permission denied.'} Run the updated supabase/schema.sql (GRANT statements) in your Supabase SQL Editor to restore table permissions.`,
      code: 'SUPABASE_PERMISSION_DENIED',
    });
    return;
  }
  res.status(400).json({ error: err?.message || fallback });
}

function dbClientForRequest(req: AuthedRequest) {
  if (hasServiceRoleKey()) return getSupabaseAdmin();
  if (req.accessToken && req.authMode === 'supabase') return getSupabaseAsUser(req.accessToken);
  return getSupabaseAnon();
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1 },
});

function handleMulterError(err: unknown, res: Response) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(400).json({ error: 'File must be 2MB or smaller.' });
      return;
    }
    res.status(400).json({ error: err.message });
    return;
  }
  res.status(400).json({ error: 'Invalid file upload.' });
}

if (!isSupabaseEnabled()) {
  ensureDirectories();
  getDb();
}

export const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Security headers (no X-Frame-Options so AI Studio preview iframe works cleanly)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// -----------------------------------------------------------------------------
// Config & Health
// -----------------------------------------------------------------------------

app.get('/api/config', asyncHandler(async (_req, res) => {
  const upiId = process.env.VITE_UPI_ID || process.env.NEXT_PUBLIC_UPI_ID || 'vetteddesk.placements@upi';
  const payeeName = process.env.VITE_UPI_PAYEE_NAME || process.env.NEXT_PUBLIC_UPI_PAYEE_NAME || 'VettedDesk Placements';
  let health = {
    enabled: false,
    serviceRoleConfigured: false,
    tablesReady: false,
    missing: [] as string[],
    resumesBucketReady: false,
  };
  try {
    health = await checkSupabaseHealth();
  } catch {
    health = {
      enabled: isSupabaseEnabled(),
      serviceRoleConfigured: hasServiceRoleKey(),
      tablesReady: false,
      missing: [],
      resumesBucketReady: false,
    };
  }
  res.json({
    upiId,
    payeeName,
    plans: PLAN_CONFIG,
    supabaseConfigured: health.enabled,
    supabaseTablesReady: health.tablesReady,
    supabaseMissingTables: health.missing,
    supabaseServiceKeyConfigured: health.serviceRoleConfigured,
    supabaseResumesBucketReady: health.resumesBucketReady,
  });
}));

app.get('/api/upi-qr', async (req, res) => {
  const planParam = String(req.query.plan || 'Monthly');
  const plan = planParam === 'Annual' ? 'Annual' : 'Monthly';
  const upiId = process.env.VITE_UPI_ID || process.env.NEXT_PUBLIC_UPI_ID || 'vetteddesk.placements@upi';
  const payeeName = process.env.VITE_UPI_PAYEE_NAME || process.env.NEXT_PUBLIC_UPI_PAYEE_NAME || 'VettedDesk Placements';
  const amount = PLAN_CONFIG[plan].amount;
  const uri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(payeeName)}&am=${amount}&cu=INR&tn=${encodeURIComponent(`VettedDesk ${plan} Plan`)}`;
  try {
    const svg = await QRCode.toString(uri, {
      type: 'svg',
      margin: 1,
      width: 220,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    });
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'no-store');
    res.send(svg);
  } catch {
    res.status(500).json({ error: 'Unable to generate UPI QR code' });
  }
});

// -----------------------------------------------------------------------------
// Auth Routes
// -----------------------------------------------------------------------------

app.get('/api/auth/admin-status', async (_req, res) => {
  const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
  if (hasEnvPasscode) {
    res.json({ needsSetup: false, envConfigured: true });
    return;
  }

  if (isSupabaseEnabled()) {
    try {
      const client = hasServiceRoleKey() ? getSupabaseAdmin() : getSupabaseAnon();
      const { data, error } = await client.from('profiles').select('id').eq('role', 'admin').limit(1);
      if (error) {
        res.json({ needsSetup: false, envConfigured: false, tablesMissing: isMissingTableError(error) });
        return;
      }
      res.json({ needsSetup: (data || []).length === 0, envConfigured: false });
      return;
    } catch {
      res.json({ needsSetup: false, envConfigured: false });
      return;
    }
  }

  const db = getDb();
  const hasClaimedAdmin = db.adminClaimed || db.profiles.some((p) => p.role === 'admin' && p.password_hash);
  res.json({
    needsSetup: !hasClaimedAdmin,
    envConfigured: false,
  });
});

const claimAdminSchema = z.object({
  full_name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(128),
});

app.post('/api/auth/claim-admin', authLimiter, asyncHandler(async (req, res) => {
  const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
  if (hasEnvPasscode) {
    res.status(409).json({ error: 'Admin account is already configured.' });
    return;
  }

  const parsed = claimAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid name, email, and password (at least 8 characters).' });
    return;
  }
  const email = parsed.data.email.toLowerCase();

  if (isSupabaseEnabled()) {
    if (!hasServiceRoleKey()) {
      res.status(400).json({
        error: 'Add SUPABASE_SERVICE_ROLE_KEY in Secrets (or set ADMIN_EMAIL and ADMIN_PASSCODE) to create the first admin account.',
      });
      return;
    }

    const adminClient = getSupabaseAdmin();
    const { data: existingAdmins, error: checkErr } = await adminClient
      .from('profiles')
      .select('id')
      .eq('role', 'admin')
      .limit(1);

    if (checkErr) {
      handleSupabaseError(checkErr, res, 'Unable to check existing admin accounts.');
      return;
    }
    if ((existingAdmins || []).length > 0) {
      res.status(409).json({ error: 'Admin account is already configured.' });
      return;
    }

    const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
      email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: { full_name: parsed.data.full_name },
    });
    if (createErr || !created?.user) {
      res.status(400).json({ error: createErr?.message || 'Unable to create admin user in Supabase.' });
      return;
    }

    const { data: profileRow, error: profileErr } = await adminClient
      .from('profiles')
      .upsert(
        {
          id: created.user.id,
          email,
          full_name: parsed.data.full_name,
          role: 'admin',
          is_subscribed: false,
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();

    if (profileErr || !profileRow) {
      handleSupabaseError(profileErr, res, 'Unable to save admin profile.');
      return;
    }

    const { data: signInData, error: signInErr } = await getSupabaseAnon().auth.signInWithPassword({
      email,
      password: parsed.data.password,
    });
    if (signInErr || !signInData?.session) {
      res.status(500).json({ error: signInErr?.message || 'Admin created, please sign in.' });
      return;
    }

    res.status(201).json({
      token: signInData.session.access_token,
      user: toPublicProfile(normalizeProfileRow(profileRow)),
    });
    return;
  }

  const db = getDb();
  const hasClaimedAdmin = db.adminClaimed || db.profiles.some((p) => p.role === 'admin' && p.password_hash);
  if (hasClaimedAdmin) {
    res.status(409).json({ error: 'Admin account is already configured.' });
    return;
  }

  const existing = db.profiles.find((p) => p.email.toLowerCase() === email);
  const passwordHash = hashPassword(parsed.data.password);

  let adminProfile: ProfileRecord;
  if (existing) {
    existing.full_name = parsed.data.full_name;
    existing.role = 'admin';
    existing.password_hash = passwordHash;
    adminProfile = existing;
  } else {
    adminProfile = {
      id: `admin-${crypto.randomUUID()}`,
      full_name: parsed.data.full_name,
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
      password_hash: passwordHash,
      created_at: new Date().toISOString(),
    };
    db.profiles.unshift(adminProfile);
  }

  db.adminClaimed = true;
  saveDb(db);

  const token = signSessionToken(adminProfile.id);
  res.status(201).json({ token, user: toPublicProfile(adminProfile) });
}));

const signupSchema = z.object({
  full_name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(128),
});

app.post('/api/auth/signup', authLimiter, asyncHandler(async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide your full name, a valid email, and a password of at least 8 characters.' });
    return;
  }
  const email = parsed.data.email.toLowerCase();

  if (isSupabaseEnabled()) {
    const anon = getSupabaseAnon();
    if (hasServiceRoleKey()) {
      const adminClient = getSupabaseAdmin();
      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password: parsed.data.password,
        email_confirm: true,
        user_metadata: { full_name: parsed.data.full_name },
      });
      if (createErr || !created?.user) {
        const msg = createErr?.message || 'Unable to create account.';
        res.status(/already/i.test(msg) ? 409 : 400).json({ error: msg });
        return;
      }

      const { data: profileRow, error: profileErr } = await adminClient
        .from('profiles')
        .upsert(
          {
            id: created.user.id,
            email,
            full_name: parsed.data.full_name,
            role: 'user',
            is_subscribed: false,
          },
          { onConflict: 'id' }
        )
        .select('*')
        .single();

      if (profileErr && isMissingTableError(profileErr)) {
        handleSupabaseError(profileErr, res, 'Unable to create student profile.');
        return;
      }

      const { data: signInData, error: signInErr } = await anon.auth.signInWithPassword({
        email,
        password: parsed.data.password,
      });
      if (signInErr || !signInData?.session) {
        res.status(500).json({ error: signInErr?.message || 'Account created. Please sign in.' });
        return;
      }

      const userProfile = profileRow
        ? normalizeProfileRow(profileRow)
        : await loadOrCreateSupabaseProfile(created.user, signInData.session.access_token);

      res.status(201).json({
        token: signInData.session.access_token,
        user: toPublicProfile(userProfile),
      });
      return;
    }

    // Anon-key only signup fallback
    const { data, error } = await anon.auth.signUp({
      email,
      password: parsed.data.password,
      options: { data: { full_name: parsed.data.full_name } },
    });
    if (error) {
      res.status(/already/i.test(error.message) ? 409 : 400).json({ error: error.message });
      return;
    }
    if (!data.session || !data.user) {
      res.status(409).json({
        error: 'Account created! Please check your email to confirm your address before signing in.',
        code: 'EMAIL_CONFIRMATION_REQUIRED',
      });
      return;
    }
    try {
      const profile = await loadOrCreateSupabaseProfile(data.user, data.session.access_token);
      res.status(201).json({ token: data.session.access_token, user: toPublicProfile(profile) });
    } catch (err) {
      const status = (err as { status?: number }).status || 500;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Profile setup failed.' });
    }
    return;
  }

  const db = getDb();
  if (db.profiles.some((p) => p.email.toLowerCase() === email)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const profile: ProfileRecord = {
    id: `usr-${crypto.randomUUID()}`,
    full_name: parsed.data.full_name,
    email,
    phone: '',
    role: 'user',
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
    password_hash: hashPassword(parsed.data.password),
    created_at: new Date().toISOString(),
  };

  db.profiles.push(profile);
  saveDb(db);

  const token = signSessionToken(profile.id);
  res.status(201).json({ token, user: toPublicProfile(profile) });
}));

const loginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(128),
});

app.post('/api/auth/login', authLimiter, asyncHandler(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email and password.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const envAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();

  // Configured env ADMIN_PASSCODE overrides admin login in both Supabase and local modes
  if (
    process.env.ADMIN_PASSCODE?.trim() &&
    (!envAdminEmail || envAdminEmail === email) &&
    verifyEnvAdminPasscode(parsed.data.password)
  ) {
    if (isSupabaseEnabled()) {
      const adminToken = signSessionToken(`env-admin:${email}`);
      res.json({
        token: adminToken,
        user: {
          id: `env-admin:${email}`,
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
          created_at: new Date().toISOString(),
        },
      });
      return;
    }

    const db = getDb();
    let admin = db.profiles.find((p) => p.role === 'admin' && p.email.toLowerCase() === email);
    if (!admin) {
      admin = {
        id: `admin-${crypto.randomUUID()}`,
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
      db.profiles.unshift(admin);
      saveDb(db);
    }
    const token = signSessionToken(admin.id);
    res.json({ token, user: toPublicProfile(admin) });
    return;
  }

  if (isSupabaseEnabled()) {
    const { data, error } = await getSupabaseAnon().auth.signInWithPassword({
      email,
      password: parsed.data.password,
    });
    if (error || !data.session || !data.user) {
      res.status(401).json({ error: error?.message || 'Invalid email or password.' });
      return;
    }
    try {
      const profile = await loadOrCreateSupabaseProfile(data.user, data.session.access_token);
      res.json({ token: data.session.access_token, user: toPublicProfile(profile) });
    } catch (err) {
      const status = (err as { status?: number }).status || 500;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Unable to load profile.' });
    }
    return;
  }

  const db = getDb();
  const user = db.profiles.find((p) => p.email.toLowerCase() === email);
  if (!user || !user.password_hash || !verifyPassword(parsed.data.password, user.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const token = signSessionToken(user.id);
  res.json({ token, user: toPublicProfile(user) });
}));

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: toPublicProfile(req.user!) });
});

// -----------------------------------------------------------------------------
// Public & Student Blind Jobs Feed (strictly strips admin-only columns)
// -----------------------------------------------------------------------------

app.get('/api/public/jobs', async (req, res) => {
  const limitParam = req.query.limit ? Math.min(Math.max(Number(req.query.limit) || 20, 1), 50) : 50;
  const search = String(req.query.q || '').trim().toLowerCase();
  const workMode = String(req.query.work_mode || '').trim();
  const skill = String(req.query.skill || '').trim().toLowerCase();

  if (isSupabaseEnabled()) {
    const client = getSupabaseAnon();
    const { data, error } = await client
      .from('public_jobs')
      .select(
        'id, title, display_company, location, work_mode, stipend, duration, description, required_skills, screening_question, status, created_at'
      )
      .order('created_at', { ascending: false });

    if (error) {
      handleSupabaseError(error, res, 'Unable to load open roles from Supabase.');
      return;
    }

    const allJobs = (data || []) as JobRecord[];
    let list = allJobs;
    if (workMode && ['Remote', 'Onsite', 'Hybrid'].includes(workMode)) {
      list = list.filter((j) => j.work_mode === workMode);
    }
    if (skill) {
      list = list.filter((j) => (j.required_skills || []).some((s) => s.toLowerCase() === skill));
    }
    if (search) {
      list = list.filter(
        (j) =>
          j.title.toLowerCase().includes(search) ||
          j.display_company.toLowerCase().includes(search) ||
          j.location.toLowerCase().includes(search) ||
          (j.required_skills || []).some((s) => s.toLowerCase().includes(search))
      );
    }

    const allSkills = Array.from(new Set(allJobs.flatMap((j) => j.required_skills || []))).sort();
    res.json({
      jobs: list.slice(0, limitParam).map(toPublicJob),
      skills: allSkills,
      totalOpen: allJobs.length,
    });
    return;
  }

  const db = getDb();
  let list = db.jobs.filter((j) => j.status === 'open');
  if (workMode && ['Remote', 'Onsite', 'Hybrid'].includes(workMode)) {
    list = list.filter((j) => j.work_mode === workMode);
  }
  if (skill) {
    list = list.filter((j) => j.required_skills.some((s) => s.toLowerCase() === skill));
  }
  if (search) {
    list = list.filter(
      (j) =>
        j.title.toLowerCase().includes(search) ||
        j.display_company.toLowerCase().includes(search) ||
        j.location.toLowerCase().includes(search) ||
        j.required_skills.some((s) => s.toLowerCase().includes(search))
    );
  }

  const allSkills = Array.from(
    new Set(db.jobs.filter((j) => j.status === 'open').flatMap((j) => j.required_skills))
  ).sort();

  res.json({
    jobs: list.slice(0, limitParam).map(toPublicJob),
    skills: allSkills,
    totalOpen: db.jobs.filter((j) => j.status === 'open').length,
  });
});

// -----------------------------------------------------------------------------
// Student Profile, Resume Upload & Signed Preview URL
// -----------------------------------------------------------------------------

const updateProfileSchema = z.object({
  full_name: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(30).optional().default(''),
  college: z.string().trim().max(160).optional().default(''),
  degree: z.string().trim().max(120).optional().default(''),
  grad_year: z.union([z.number().int().min(2020).max(2035), z.null()]).optional(),
  cgpa: z.union([z.number().min(0).max(10), z.null()]).optional(),
  skills: z.array(z.string().trim().min(1).max(40)).max(25).optional().default([]),
  preferred_role: z.string().trim().max(120).optional().default(''),
  github_url: safeHttpUrl.optional().default(''),
  linkedin_url: safeHttpUrl.optional().default(''),
  portfolio_url: safeHttpUrl.optional().default(''),
});

app.put('/api/profile', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile fields.' });
    return;
  }

  if (req.user!.id.startsWith('env-admin:')) {
    res.status(400).json({ error: 'The environment admin account does not have a student profile.' });
    return;
  }

  if (isSupabaseEnabled() && req.authMode === 'supabase') {
    const client = dbClientForRequest(req);
    const updatePayload = {
      full_name: parsed.data.full_name,
      phone: parsed.data.phone,
      college: parsed.data.college,
      degree: parsed.data.degree,
      grad_year: parsed.data.grad_year ?? null,
      cgpa: parsed.data.cgpa ?? null,
      skills: Array.from(new Set(parsed.data.skills)),
      preferred_role: parsed.data.preferred_role,
      github_url: parsed.data.github_url,
      linkedin_url: parsed.data.linkedin_url,
      portfolio_url: parsed.data.portfolio_url,
    };

    const { data, error } = await client
      .from('profiles')
      .update(updatePayload)
      .eq('id', req.user!.id)
      .select('*')
      .single();

    if (error || !data) {
      handleSupabaseError(error, res, 'Unable to update profile in Supabase.');
      return;
    }

    res.json({ user: toPublicProfile(normalizeProfileRow(data)) });
    return;
  }

  const db = getDb();
  const profile = db.profiles.find((p) => p.id === req.user!.id);
  if (!profile) {
    res.status(404).json({ error: 'Profile not found.' });
    return;
  }

  profile.full_name = parsed.data.full_name;
  profile.phone = parsed.data.phone;
  profile.college = parsed.data.college;
  profile.degree = parsed.data.degree;
  profile.grad_year = parsed.data.grad_year ?? null;
  profile.cgpa = parsed.data.cgpa ?? null;
  profile.skills = Array.from(new Set(parsed.data.skills));
  profile.preferred_role = parsed.data.preferred_role;
  profile.github_url = parsed.data.github_url;
  profile.linkedin_url = parsed.data.linkedin_url;
  profile.portfolio_url = parsed.data.portfolio_url;

  saveDb(db);
  res.json({ user: toPublicProfile(profile) });
}));

app.post('/api/profile/resume', requireAuth, (req: AuthedRequest, res, next) => {
  upload.single('resume')(req, res, async (err) => {
    try {
      if (err) {
        handleMulterError(err, res);
        return;
      }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Select a PDF resume to upload.' });
      return;
    }
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext !== '.pdf' || file.mimetype !== 'application/pdf' || !isPdfBuffer(file.buffer)) {
      res.status(400).json({ error: 'Only valid PDF files are accepted (max 2MB).' });
      return;
    }

    const safeUserId = sanitizeId(req.user!.id);
    const storagePath = `${safeUserId}/resume.pdf`;

    if (req.user!.id.startsWith('env-admin:')) {
      res.status(400).json({ error: 'The environment admin account does not have a student resume.' });
      return;
    }

    if (isSupabaseEnabled() && req.authMode === 'supabase') {
      const client = dbClientForRequest(req);
      const { error: uploadErr } = await client.storage
        .from('resumes')
        .upload(storagePath, file.buffer, {
          contentType: 'application/pdf',
          upsert: true,
        });

      if (uploadErr) {
        res.status(400).json({ error: uploadErr.message || 'Unable to upload PDF to Supabase Storage.' });
        return;
      }

      const { data: updated, error: updateErr } = await client
        .from('profiles')
        .update({ resume_path: storagePath })
        .eq('id', req.user!.id)
        .select('*')
        .single();

      if (updateErr || !updated) {
        handleSupabaseError(updateErr, res, 'Resume uploaded, but failed to update profile.');
        return;
      }

      res.json({ user: toPublicProfile(normalizeProfileRow(updated)), resume_path: storagePath });
      return;
    }

    const db = getDb();
    const profile = db.profiles.find((p) => p.id === req.user!.id);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    const relPath = path.join(safeUserId, 'resume.pdf');
    const targetPath = resolveSafePath(RESUMES_DIR, relPath);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, file.buffer);

      profile.resume_path = storagePath;
      saveDb(db);

      res.json({ user: toPublicProfile(profile), resume_path: storagePath });
    } catch (innerErr) {
      next(innerErr);
    }
  });
});

app.get('/api/resumes/signed/:userId', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
  const targetUserId = String(req.params.userId || '');
  const isOwner = req.user!.id === targetUserId;
  const isAdmin = req.user!.role === 'admin';
  if (!isOwner && !isAdmin) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  if (isSupabaseEnabled()) {
    const client = dbClientForRequest(req);
    const { data: profile, error } = await client
      .from('profiles')
      .select('resume_path')
      .eq('id', targetUserId)
      .maybeSingle();

    if (error) {
      handleSupabaseError(error, res, 'Unable to look up resume.');
      return;
    }
    if (!profile?.resume_path) {
      res.status(404).json({ error: 'Resume not found.' });
      return;
    }

    const { data: signed, error: signErr } = await client.storage
      .from('resumes')
      .createSignedUrl(profile.resume_path, 300);

    if (signErr || !signed?.signedUrl) {
      res.status(400).json({ error: signErr?.message || 'Unable to generate signed URL.' });
      return;
    }

    res.json({ url: signed.signedUrl, expiresInSeconds: 300 });
    return;
  }

  const db = getDb();
  const target = db.profiles.find((p) => p.id === targetUserId);
  if (!target || !target.resume_path) {
    res.status(404).json({ error: 'Resume not found.' });
    return;
  }

  const qs = signFileAccessToken('resume', target.id, 300);
  res.json({ url: `/api/files/signed?${qs}`, expiresInSeconds: 300 });
}));

app.get('/api/screenshots/signed/:subId', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
  const subId = String(req.params.subId || '');

  if (isSupabaseEnabled()) {
    const client = dbClientForRequest(req);
    const { data: sub, error } = await client
      .from('subscriptions')
      .select('id, user_id, screenshot_path')
      .eq('id', subId)
      .maybeSingle();

    if (error || !sub?.screenshot_path) {
      res.status(404).json({ error: 'Screenshot not found.' });
      return;
    }
    if (req.user!.role !== 'admin' && req.user!.id !== sub.user_id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const qs = signFileAccessToken('screenshot', sub.id, 300);
    res.json({ url: `/api/files/signed?${qs}`, expiresInSeconds: 300 });
    return;
  }

  const db = getDb();
  const sub = db.subscriptions.find((s) => s.id === subId);
  if (!sub || !sub.screenshot_path) {
    res.status(404).json({ error: 'Screenshot not found.' });
    return;
  }
  if (req.user!.role !== 'admin' && req.user!.id !== sub.user_id) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const qs = signFileAccessToken('screenshot', sub.id, 300);
  res.json({ url: `/api/files/signed?${qs}`, expiresInSeconds: 300 });
}));

app.get('/api/files/signed', asyncHandler(async (req: Request, res: Response) => {
  const kind = String(req.query.kind || '');
  const id = String(req.query.id || '');
  const exp = String(req.query.exp || '');
  const sig = String(req.query.sig || '');

  if (!verifyFileAccessToken(kind, id, exp, sig)) {
    res.status(403).json({ error: 'Signed link is invalid or expired.' });
    return;
  }

  if (kind === 'screenshot') {
    let screenshotPath: string | null = null;
    if (isSupabaseEnabled() && hasServiceRoleKey()) {
      const { data } = await getSupabaseAdmin()
        .from('subscriptions')
        .select('screenshot_path')
        .eq('id', id)
        .maybeSingle();
      screenshotPath = data?.screenshot_path || null;
    } else {
      screenshotPath = getDb().subscriptions.find((s) => s.id === id)?.screenshot_path || null;
    }
    if (!screenshotPath) {
      res.status(404).json({ error: 'Screenshot missing.' });
      return;
    }
    const targetPath = resolveSafePath(SCREENSHOTS_DIR, screenshotPath);
    if (!fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'Screenshot file not found.' });
      return;
    }
    const ext = path.extname(targetPath).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(targetPath);
    return;
  }

  if (kind === 'resume') {
    const db = getDb();
    const profile = db.profiles.find((p) => p.id === id);
    if (!profile || !profile.resume_path) {
      res.status(404).json({ error: 'Resume missing.' });
      return;
    }
    const targetPath = resolveSafePath(RESUMES_DIR, profile.resume_path);
    if (!fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'Resume file not found.' });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="resume.pdf"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(targetPath);
  }
}));

// -----------------------------------------------------------------------------
// Student Applications
// -----------------------------------------------------------------------------

app.get('/api/applications', requireAuth, async (req: AuthedRequest, res) => {
  if (isSupabaseEnabled() && req.authMode === 'supabase') {
    const client = dbClientForRequest(req);
    const { data: apps, error } = await client
      .from('applications')
      .select('id, job_id, user_id, screening_answer, status, created_at')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false });

    if (error) {
      handleSupabaseError(error, res, 'Unable to load applications.');
      return;
    }

    const jobIds = Array.from(new Set((apps || []).map((a) => a.job_id)));
    const jobsMap = new Map<string, ReturnType<typeof toPublicJob>>();
    if (jobIds.length > 0) {
      const { data: jobRows } = await client
        .from('jobs')
        .select(
          'id, title, display_company, location, work_mode, stipend, duration, description, required_skills, screening_question, status, created_at'
        )
        .in('id', jobIds);
      for (const j of jobRows || []) {
        jobsMap.set(j.id, toPublicJob(j as JobRecord));
      }
    }

    res.json({
      applications: (apps || []).map((a) => ({
        ...a,
        job: jobsMap.get(a.job_id) || null,
      })),
    });
    return;
  }

  const db = getDb();
  const mine = db.applications
    .filter((a) => a.user_id === req.user!.id)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map((appItem) => {
      const job = db.jobs.find((j) => j.id === appItem.job_id);
      return {
        id: appItem.id,
        job_id: appItem.job_id,
        user_id: appItem.user_id,
        screening_answer: appItem.screening_answer,
        status: appItem.status,
        created_at: appItem.created_at,
        job: job ? toPublicJob(job) : null,
      };
    });
  res.json({ applications: mine });
});

const createApplicationSchema = z.object({
  job_id: z.string().trim().min(1).max(120),
  screening_answer: z.string().trim().max(1500).optional().default(''),
});

app.post('/api/applications', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = createApplicationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid application submission.' });
    return;
  }

  if (!isSubscriptionActive(req.user!)) {
    res.status(403).json({ error: 'Active subscription required to express interest.', code: 'SUBSCRIPTION_REQUIRED' });
    return;
  }
  if (!req.user!.resume_path) {
    res.status(400).json({ error: 'Upload your PDF resume on your profile first.', code: 'RESUME_REQUIRED' });
    return;
  }

  if (isSupabaseEnabled() && req.authMode === 'supabase') {
    const client = dbClientForRequest(req);
    const { data: job, error: jobErr } = await client
      .from('public_jobs')
      .select(
        'id, title, display_company, location, work_mode, stipend, duration, description, required_skills, screening_question, status, created_at'
      )
      .eq('id', parsed.data.job_id)
      .maybeSingle();

    if (jobErr) {
      handleSupabaseError(jobErr, res, 'Unable to verify job.');
      return;
    }
    if (!job) {
      res.status(404).json({ error: 'This role is no longer open.' });
      return;
    }

    const { data: created, error: insertErr } = await client
      .from('applications')
      .insert({
        job_id: job.id,
        user_id: req.user!.id,
        screening_answer: parsed.data.screening_answer || null,
        status: 'interested',
      })
      .select('id, job_id, user_id, screening_answer, status, created_at')
      .single();

    if (insertErr) {
      if (insertErr.code === '23505') {
        res.status(409).json({ error: 'You have already expressed interest in this role.' });
        return;
      }
      handleSupabaseError(insertErr, res, 'Unable to submit application.');
      return;
    }

    res.status(201).json({
      application: {
        ...created,
        job: toPublicJob(job as JobRecord),
      },
    });
    return;
  }

  const db = getDb();
  const user = db.profiles.find((p) => p.id === req.user!.id);
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }

  const job = db.jobs.find((j) => j.id === parsed.data.job_id && j.status === 'open');
  if (!job) {
    res.status(404).json({ error: 'This role is no longer open.' });
    return;
  }

  if (db.applications.some((a) => a.job_id === job.id && a.user_id === user.id)) {
    res.status(409).json({ error: 'You have already expressed interest in this role.' });
    return;
  }

  const record: ApplicationRecord = {
    id: `app-${crypto.randomUUID()}`,
    job_id: job.id,
    user_id: user.id,
    screening_answer: parsed.data.screening_answer || null,
    status: 'interested',
    admin_notes: null,
    created_at: new Date().toISOString(),
  };

  db.applications.unshift(record);
  saveDb(db);

  res.status(201).json({
    application: {
      id: record.id,
      job_id: record.job_id,
      user_id: record.user_id,
      screening_answer: record.screening_answer,
      status: record.status,
      created_at: record.created_at,
      job: toPublicJob(job),
    },
  });
});

// -----------------------------------------------------------------------------
// Student Subscriptions (Manual UPI UTR + Optional Screenshot)
// -----------------------------------------------------------------------------

app.get('/api/subscriptions', requireAuth, async (req: AuthedRequest, res) => {
  if (isSupabaseEnabled() && req.authMode === 'supabase') {
    const client = dbClientForRequest(req);
    const { data, error } = await client
      .from('subscriptions')
      .select('*')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false });

    if (error) {
      handleSupabaseError(error, res, 'Unable to load payment history.');
      return;
    }
    res.json({ subscriptions: data || [] });
    return;
  }

  const db = getDb();
  const mine = db.subscriptions
    .filter((s) => s.user_id === req.user!.id)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  res.json({ subscriptions: mine });
});

app.post('/api/subscriptions', requireAuth, subscriptionLimiter, (req: AuthedRequest, res, next) => {
  upload.single('screenshot')(req, res, async (err) => {
    let savedScreenshotTarget: string | null = null;
    const cleanupScreenshot = () => {
      if (savedScreenshotTarget) {
        try {
          if (fs.existsSync(savedScreenshotTarget)) fs.unlinkSync(savedScreenshotTarget);
        } catch {
          // Best-effort cleanup
        }
        savedScreenshotTarget = null;
      }
    };
    try {
      if (err) {
        handleMulterError(err, res);
        return;
      }

      const bodySchema = z.object({
        plan_name: z.enum(['Monthly', 'Annual']),
        utr_reference: z
          .string()
          .trim()
          .min(6, 'UTR / Transaction ID must be at least 6 characters.')
          .max(64)
          .regex(/^[A-Za-z0-9._/-]+$/, 'UTR / Transaction ID may only contain letters, numbers, hyphens, dots, slashes, or underscores.'),
      });

      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment submission.' });
        return;
      }

      const normalizedUtr = parsed.data.utr_reference.toLowerCase();
      const escapedUtrPattern = parsed.data.utr_reference.replace(/[\\%_]/g, '\\$&');

      if (isSupabaseEnabled() && req.authMode === 'supabase') {
        const client = dbClientForRequest(req);
        const { data: dupRows, error: dupErr } = await client
          .from('subscriptions')
          .select('id, status')
          .ilike('utr_reference', escapedUtrPattern)
          .in('status', ['pending', 'active'])
          .limit(1);

        if (dupErr) {
          handleSupabaseError(dupErr, res, 'Unable to validate UTR reference.');
          return;
        }
        if ((dupRows || []).length > 0) {
          res.status(409).json({ error: 'This UTR reference has already been submitted.' });
          return;
        }
      } else {
        const existingDb = getDb();
        if (
          existingDb.subscriptions.some(
            (s) =>
              (s.status === 'pending' || s.status === 'active') &&
              s.utr_reference.trim().toLowerCase() === normalizedUtr
          )
        ) {
          res.status(409).json({ error: 'This UTR reference has already been submitted.' });
          return;
        }
      }

      const plan = PLAN_CONFIG[parsed.data.plan_name];
      let screenshotPath: string | null = null;
      const tempId = crypto.randomUUID();

      if (req.file) {
        const ext = detectImageExtension(req.file.buffer);
        if (!ext) {
          res.status(400).json({ error: 'Payment screenshot must be a valid PNG, JPG, or WEBP image (max 2MB).' });
          return;
        }
        const filename = `${sanitizeId(tempId)}.${ext}`;
        const target = resolveSafePath(SCREENSHOTS_DIR, filename);
        fs.writeFileSync(target, req.file.buffer);
        savedScreenshotTarget = target;
        screenshotPath = filename;
      }

      if (isSupabaseEnabled() && req.authMode === 'supabase') {
        const client = dbClientForRequest(req);
        const { data: created, error: insertErr } = await client
          .from('subscriptions')
          .insert({
            user_id: req.user!.id,
            plan_name: parsed.data.plan_name,
            duration_days: plan.duration_days,
            amount: plan.amount,
            payment_provider: 'manual_upi',
            utr_reference: parsed.data.utr_reference,
            screenshot_path: screenshotPath,
            status: 'pending',
          })
          .select('*')
          .single();

        if (insertErr || !created) {
          cleanupScreenshot();
          if (insertErr?.code === '23505') {
            res.status(409).json({ error: 'This UTR reference has already been submitted.' });
            return;
          }
          handleSupabaseError(insertErr, res, 'Unable to submit payment request.');
          return;
        }
        res.status(201).json({ subscription: created });
        return;
      }

      const db = getDb();
      const sub: SubscriptionRecord = {
        id: `sub-${tempId}`,
        user_id: req.user!.id,
        plan_name: parsed.data.plan_name,
        duration_days: plan.duration_days,
        amount: plan.amount,
        payment_provider: 'manual_upi',
        utr_reference: parsed.data.utr_reference,
        screenshot_path: screenshotPath,
        status: 'pending',
        reviewed_at: null,
        created_at: new Date().toISOString(),
      };

      db.subscriptions.unshift(sub);
      saveDb(db);
      res.status(201).json({ subscription: sub });
    } catch (innerErr) {
      cleanupScreenshot();
      next(innerErr);
    }
  });
});

// -----------------------------------------------------------------------------
// Admin Panel Routes (Strictly require role === 'admin')
// -----------------------------------------------------------------------------

app.get('/api/admin/overview', requireAdmin, async (req: AuthedRequest, res) => {
  if (isSupabaseEnabled()) {
    const client = hasServiceRoleKey() ? getSupabaseAdmin() : dbClientForRequest(req);
    const [profilesRes, jobsRes, appsRes, subsRes] = await Promise.all([
      client.from('profiles').select('*').eq('role', 'user'),
      hasServiceRoleKey() ? client.from('jobs').select('*') : client.rpc('get_admin_jobs'),
      client.from('applications').select('*').order('created_at', { ascending: false }),
      client.from('subscriptions').select('*').order('created_at', { ascending: false }),
    ]);

    const firstErr = profilesRes.error || jobsRes.error || appsRes.error || subsRes.error;
    if (firstErr) {
      handleSupabaseError(firstErr, res, 'Unable to load admin overview.');
      return;
    }

    const candidates = (profilesRes.data || []).map(normalizeProfileRow);
    const jobs = (jobsRes.data || []) as JobRecord[];
    const apps = (appsRes.data || []) as ApplicationRecord[];
    const subs = (subsRes.data || []) as SubscriptionRecord[];

    const activeSubscribers = candidates.filter((p) => isSubscriptionActive(p)).length;
    const pendingPayments = subs.filter((s) => s.status === 'pending').length;
    const openJobs = jobs.filter((j) => j.status === 'open').length;
    const totalCommissionPipeline = jobs
      .filter((j) => j.commission_status !== 'paid')
      .reduce((sum, j) => sum + Number(j.commission_fee || 0), 0);
    const commissionPaid = jobs
      .filter((j) => j.commission_status === 'paid')
      .reduce((sum, j) => sum + Number(j.commission_fee || 0), 0);

    const recentApplications = apps.slice(0, 6).map((appItem) => {
      const candidate = candidates.find((p) => p.id === appItem.user_id);
      const job = jobs.find((j) => j.id === appItem.job_id);
      return {
        id: appItem.id,
        status: appItem.status,
        created_at: appItem.created_at,
        candidate_name: candidate?.full_name || 'Unknown Candidate',
        candidate_college: candidate?.college || '',
        job_title: job?.title || 'Deleted Role',
        job_id: appItem.job_id,
        real_company_name: job?.real_company_name || '',
      };
    });

    const pendingQueue = subs
      .filter((s) => s.status === 'pending')
      .slice(0, 5)
      .map((s) => {
        const candidate = candidates.find((p) => p.id === s.user_id);
        return {
          ...s,
          candidate_name: candidate?.full_name || 'Unknown',
          candidate_email: candidate?.email || '',
        };
      });

    res.json({
      kpis: {
        totalCandidates: candidates.length,
        activeSubscribers,
        pendingPayments,
        openJobs,
        totalCommissionPipeline,
        commissionPaid,
        totalApplications: apps.length,
      },
      recentApplications,
      pendingQueue,
    });
    return;
  }

  const db = getDb();
  const candidates = db.profiles.filter((p) => p.role === 'user');
  const activeSubscribers = candidates.filter((p) => isSubscriptionActive(p)).length;
  const pendingPayments = db.subscriptions.filter((s) => s.status === 'pending').length;
  const openJobs = db.jobs.filter((j) => j.status === 'open').length;

  const totalCommissionPipeline = db.jobs
    .filter((j) => j.commission_status !== 'paid')
    .reduce((sum, j) => sum + j.commission_fee, 0);
  const commissionPaid = db.jobs
    .filter((j) => j.commission_status === 'paid')
    .reduce((sum, j) => sum + j.commission_fee, 0);

  const recentApplications = db.applications.slice(0, 6).map((appItem) => {
    const candidate = db.profiles.find((p) => p.id === appItem.user_id);
    const job = db.jobs.find((j) => j.id === appItem.job_id);
    return {
      id: appItem.id,
      status: appItem.status,
      created_at: appItem.created_at,
      candidate_name: candidate?.full_name || 'Unknown Candidate',
      candidate_college: candidate?.college || '',
      job_title: job?.title || 'Deleted Role',
      job_id: appItem.job_id,
      real_company_name: job?.real_company_name || '',
    };
  });

  const pendingQueue = db.subscriptions
    .filter((s) => s.status === 'pending')
    .slice(0, 5)
    .map((s) => {
      const candidate = db.profiles.find((p) => p.id === s.user_id);
      return {
        ...s,
        candidate_name: candidate?.full_name || 'Unknown',
        candidate_email: candidate?.email || '',
      };
    });

  res.json({
    kpis: {
      totalCandidates: candidates.length,
      activeSubscribers,
      pendingPayments,
      openJobs,
      totalCommissionPipeline,
      commissionPaid,
      totalApplications: db.applications.length,
    },
    recentApplications,
    pendingQueue,
  });
});

app.get('/api/admin/jobs', requireAdmin, async (req: AuthedRequest, res) => {
  if (isSupabaseEnabled()) {
    const client = hasServiceRoleKey() ? getSupabaseAdmin() : dbClientForRequest(req);
    const [jobsRes, appsRes] = await Promise.all([
      hasServiceRoleKey()
        ? client.from('jobs').select('*').order('created_at', { ascending: false })
        : client.rpc('get_admin_jobs'),
      client.from('applications').select('job_id, status'),
    ]);
    if (jobsRes.error) {
      handleSupabaseError(jobsRes.error, res, 'Unable to load jobs.');
      return;
    }
    const apps = appsRes.data || [];
    const jobs = ((jobsRes.data || []) as JobRecord[]).map((job) => ({
      ...job,
      commission_fee: Number(job.commission_fee || 0),
      applicant_count: apps.filter((a) => a.job_id === job.id).length,
      shortlisted_count: apps.filter(
        (a) => a.job_id === job.id && ['shortlisted', 'forwarded', 'interviewing', 'hired'].includes(a.status)
      ).length,
    }));
    res.json({ jobs });
    return;
  }

  const db = getDb();
  const jobs = db.jobs
    .slice()
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map((job) => ({
      ...job,
      applicant_count: db.applications.filter((a) => a.job_id === job.id).length,
      shortlisted_count: db.applications.filter(
        (a) => a.job_id === job.id && ['shortlisted', 'forwarded', 'interviewing', 'hired'].includes(a.status)
      ).length,
    }));
  res.json({ jobs });
});

const jobSchema = z.object({
  title: z.string().trim().min(2).max(140),
  display_company: z.string().trim().min(2).max(140),
  real_company_name: z.string().trim().min(2).max(140),
  hr_contact: z.string().trim().min(2).max(180),
  commission_fee: z.number().min(0).max(5000000),
  commission_status: z.enum(['pending', 'invoiced', 'paid']),
  location: z.string().trim().min(2).max(120),
  work_mode: z.enum(['Remote', 'Onsite', 'Hybrid']),
  stipend: z.string().trim().min(1).max(80),
  duration: z.string().trim().min(1).max(60),
  description: z.string().trim().min(10).max(3000),
  required_skills: z.array(z.string().trim().min(1).max(40)).max(20),
  screening_question: z.string().trim().max(400).optional().default(''),
  status: z.enum(['open', 'closed']).default('open'),
});

app.post('/api/admin/jobs', requireAdmin, async (req: AuthedRequest, res) => {
  const parsed = jobSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid job details.' });
    return;
  }

  if (isSupabaseEnabled()) {
    const client = hasServiceRoleKey() ? getSupabaseAdmin() : dbClientForRequest(req);
    const payload = {
      ...parsed.data,
      required_skills: Array.from(new Set(parsed.data.required_skills)),
      screening_question: parsed.data.screening_question || null,
    };
    const { data, error } = await client.from('jobs').insert(payload).select('*').single();
    if (error || !data) {
      handleSupabaseError(error, res, 'Unable to publish job.');
      return;
    }
    res.status(201).json({ job: data });
    return;
  }

  const db = getDb();
  const job: JobRecord = {
    id: `job-${crypto.randomUUID()}`,
    ...parsed.data,
    required_skills: Array.from(new Set(parsed.data.required_skills)),
    screening_question: parsed.data.screening_question || null,
    created_at: new Date().toISOString(),
  };

  db.jobs.unshift(job);
  saveDb(db);
  res.status(201).json({ job });
});

app.put('/api/admin/jobs/:id', requireAdmin, async (req: AuthedRequest, res) => {
  const parsed = jobSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update payload.' });
    return;
  }

  if (isSupabaseEnabled()) {
    const client = hasServiceRoleKey() ? getSupabaseAdmin() : dbClientForRequest(req);
    const patch = {
      ...parsed.data,
      ...(parsed.data.required_skills
        ? { required_skills: Array.from(new Set(parsed.data.required_skills)) }
        : {}),
      ...(parsed.data.screening_question !== undefined
        ? { screening_question: parsed.data.screening_question || null }
        : {}),
    };
    const { data, error } = await client
      .from('jobs')
      .update(patch)
      .eq('id', req.params.id)
      .select('*')
      .single();

    if (error || !data) {
      handleSupabaseError(error, res, 'Unable to update job.');
      return;
    }
    res.json({ job: data });
    return;
  }

  const db = getDb();
  const job = db.jobs.find((j) => j.id === req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }

  Object.assign(job, {
    ...parsed.data,
    ...(parsed.data.required_skills
      ? { required_skills: Array.from(new Set(parsed.data.required_skills)) }
      : {}),
    ...(parsed.data.screening_question !== undefined
      ? { screening_question: parsed.data.screening_question || null }
      : {}),
  });

  saveDb(db);
  res.json({ job });
});

app.delete('/api/admin/jobs/:id', requireAdmin, async (req: AuthedRequest, res) => {
  if (isSupabaseEnabled()) {
    const client = hasServiceRoleKey() ? getSupabaseAdmin() : dbClientForRequest(req);
    const { error } = await client.from('jobs').delete().eq('id', req.params.id);
    if (error) {
      handleSupabaseError(error, res, 'Unable to delete job.');
      return;
    }
    res.json({ ok: true });
    return;
  }

  const db = getDb();
  const idx = db.jobs.findIndex((j) => j.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  const jobId = db.jobs[idx].id;
  db.jobs.splice(idx, 1);
  db.applications = db.applications.filter((a) => a.job_id !== jobId);
  saveDb(db);
  res.json({ ok: true });
});

app.get('/api/admin/jobs/:id', requireAdmin, async (req: AuthedRequest, res) => {
  if (isSupabaseEnabled()) {
    const client = hasServiceRoleKey() ? getSupabaseAdmin() : dbClientForRequest(req);
    let job: JobRecord | null = null;
    if (hasServiceRoleKey()) {
      const { data, error } = await client.from('jobs').select('*').eq('id', req.params.id).maybeSingle();
      if (error) {
        handleSupabaseError(error, res, 'Unable to load job.');
        return;
      }
      job = data as JobRecord | null;
    } else {
      const { data, error } = await client.rpc('get_admin_jobs');
      if (error) {
        handleSupabaseError(error, res, 'Unable to load job.');
        return;
      }
      job = ((data || []) as JobRecord[]).find((j) => j.id === req.params.id) || null;
    }

    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }

    const { data: apps, error: appsErr } = await client
      .from('applications')
      .select('*')
      .eq('job_id', job.id)
      .order('created_at', { ascending: false });
    if (appsErr) {
      handleSupabaseError(appsErr, res, 'Unable to load applicants.');
      return;
    }

    const userIds = Array.from(new Set((apps || []).map((a) => a.user_id)));
    const profilesMap = new Map<string, ProfileRecord>();
    if (userIds.length > 0) {
      const { data: profs } = await client.from('profiles').select('*').in('id', userIds);
      for (const p of profs || []) {
        profilesMap.set(String(p.id), normalizeProfileRow(p));
      }
    }

    const applicants = (apps || []).map((appItem) => {
      const candidate = profilesMap.get(appItem.user_id) || null;
      return {
        ...appItem,
        candidate: candidate ? toPublicProfile(candidate) : null,
        skill_match: candidate ? calculateSkillMatch(candidate.skills, job!.required_skills || []) : 0,
      };
    });

    res.json({ job: { ...job, commission_fee: Number(job.commission_fee || 0) }, applicants });
    return;
  }

  const db = getDb();
  const job = db.jobs.find((j) => j.id === req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }

  const applicants = db.applications
    .filter((a) => a.job_id === job.id)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map((appItem) => {
      const candidate = db.profiles.find((p) => p.id === appItem.user_id);
      return {
        ...appItem,
        candidate: candidate ? toPublicProfile(candidate) : null,
        skill_match: candidate ? calculateSkillMatch(candidate.skills, job.required_skills) : 0,
      };
    });

  res.json({ job, applicants });
});

const updateApplicationSchema = z.object({
  status: z.enum(['interested', 'shortlisted', 'forwarded', 'interviewing', 'hired', 'rejected']).optional(),
  admin_notes: z.string().trim().max(1500).optional(),
});

app.patch('/api/admin/applications/:id', requireAdmin, async (req: AuthedRequest, res) => {
  const parsed = updateApplicationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid application update.' });
    return;
  }

  if (isSupabaseEnabled()) {
    const client = hasServiceRoleKey() ? getSupabaseAdmin() : dbClientForRequest(req);
    const { data, error } = await client
      .from('applications')
      .update(parsed.data)
      .eq('id', req.params.id)
      .select('*')
      .single();
    if (error || !data) {
      handleSupabaseError(error, res, 'Unable to update application.');
      return;
    }
    res.json({ application: data });
    return;
  }

  const db = getDb();
  const appItem = db.applications.find((a) => a.id === req.params.id);
  if (!appItem) {
    res.status(404).json({ error: 'Application not found.' });
    return;
  }
  if (parsed.data.status) appItem.status = parsed.data.status;
  if (parsed.data.admin_notes !== undefined) appItem.admin_notes = parsed.data.admin_notes;
  saveDb(db);
  res.json({ application: appItem });
});

app.get('/api/admin/jobs/:id/export', requireAdmin, async (req: AuthedRequest, res) => {
  const statusFilter = String(req.query.scope || 'shortlist');
  let jobTitle = 'shortlist';
  let requiredSkills: string[] = [];
  let apps: ApplicationRecord[] = [];
  const profilesMap = new Map<string, ProfileRecord>();

  if (isSupabaseEnabled()) {
    const client = hasServiceRoleKey() ? getSupabaseAdmin() : dbClientForRequest(req);
    const { data: job } = await client.from('jobs').select('id, title, required_skills').eq('id', req.params.id).maybeSingle();
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    jobTitle = job.title;
    requiredSkills = job.required_skills || [];
    const { data: appRows } = await client.from('applications').select('*').eq('job_id', job.id);
    apps = (appRows || []) as ApplicationRecord[];
    const userIds = Array.from(new Set(apps.map((a) => a.user_id)));
    if (userIds.length > 0) {
      const { data: profs } = await client.from('profiles').select('*').in('id', userIds);
      for (const p of profs || []) {
        profilesMap.set(String(p.id), normalizeProfileRow(p));
      }
    }
  } else {
    const db = getDb();
    const job = db.jobs.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    jobTitle = job.title;
    requiredSkills = job.required_skills;
    apps = db.applications.filter((a) => a.job_id === job.id);
    for (const p of db.profiles) {
      profilesMap.set(p.id, p);
    }
  }

  if (statusFilter === 'shortlist') {
    const shortlistApps = apps.filter((a) =>
      ['shortlisted', 'forwarded', 'interviewing', 'hired'].includes(a.status)
    );
    apps = shortlistApps.length > 0 ? shortlistApps : apps;
  }

  const headers = [
    'Candidate Name',
    'Email',
    'Phone',
    'College',
    'Degree',
    'Grad Year',
    'CGPA',
    'Skills',
    'Skill Match %',
    'Application Status',
    'Screening Answer',
    'GitHub',
    'LinkedIn',
    'Portfolio',
  ];

  const rows = apps.map((appItem) => {
    const c = profilesMap.get(appItem.user_id);
    return [
      c?.full_name || '',
      c?.email || '',
      c?.phone || '',
      c?.college || '',
      c?.degree || '',
      c?.grad_year ?? '',
      c?.cgpa ?? '',
      (c?.skills || []).join('; '),
      c ? calculateSkillMatch(c.skills, requiredSkills) : 0,
      appItem.status,
      appItem.screening_answer || '',
      c?.github_url || '',
      c?.linkedin_url || '',
      c?.portfolio_url || '',
    ].map(csvCell).join(',');
  });

  const csv = [headers.map(csvCell).join(','), ...rows].join('\r\n');
  const safeSlug = sanitizeId(jobTitle.toLowerCase().replace(/\s+/g, '-')) || 'shortlist';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}-shortlist.csv"`);
  res.send(csv);
});

app.get('/api/admin/candidates', requireAdmin, async (req: AuthedRequest, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const skill = String(req.query.skill || '').trim().toLowerCase();
  const gradYear = req.query.grad_year ? Number(req.query.grad_year) : null;
  const minCgpa = req.query.min_cgpa ? Number(req.query.min_cgpa) : null;
  const subFilter = String(req.query.subscription || 'all');

  let baseCandidates: ProfileRecord[] = [];
  let appCounts = new Map<string, number>();

  if (isSupabaseEnabled()) {
    const client = hasServiceRoleKey() ? getSupabaseAdmin() : dbClientForRequest(req);
    const [profsRes, appsRes] = await Promise.all([
      client.from('profiles').select('*').eq('role', 'user').order('created_at', { ascending: false }),
      client.from('applications').select('user_id'),
    ]);
    if (profsRes.error) {
      handleSupabaseError(profsRes.error, res, 'Unable to load candidates.');
      return;
    }
    baseCandidates = (profsRes.data || []).map(normalizeProfileRow);
    for (const row of appsRes.data || []) {
      const id = String(row.user_id);
      appCounts.set(id, (appCounts.get(id) || 0) + 1);
    }
  } else {
    const db = getDb();
    baseCandidates = db.profiles.filter((p) => p.role === 'user');
    for (const a of db.applications) {
      appCounts.set(a.user_id, (appCounts.get(a.user_id) || 0) + 1);
    }
  }

  let candidates = baseCandidates;
  if (q) {
    candidates = candidates.filter(
      (c) =>
        c.full_name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.college.toLowerCase().includes(q) ||
        c.skills.some((s) => s.toLowerCase().includes(q))
    );
  }
  if (skill) {
    candidates = candidates.filter((c) => c.skills.some((s) => s.toLowerCase() === skill));
  }
  if (gradYear && Number.isFinite(gradYear)) {
    candidates = candidates.filter((c) => c.grad_year === gradYear);
  }
  if (minCgpa !== null && Number.isFinite(minCgpa)) {
    candidates = candidates.filter((c) => (c.cgpa ?? 0) >= minCgpa);
  }
  if (subFilter === 'active') {
    candidates = candidates.filter((c) => isSubscriptionActive(c));
  } else if (subFilter === 'inactive') {
    candidates = candidates.filter((c) => !isSubscriptionActive(c));
  }

  const allSkills = Array.from(new Set(baseCandidates.flatMap((p) => p.skills))).sort();
  const gradYears = Array.from(
    new Set(baseCandidates.filter((p) => p.grad_year !== null).map((p) => p.grad_year as number))
  ).sort();

  res.json({
    candidates: candidates.map((c) => ({
      ...toPublicProfile(c),
      application_count: appCounts.get(c.id) || 0,
      subscription_active: isSubscriptionActive(c),
    })),
    skills: allSkills,
    gradYears,
  });
});

app.get('/api/admin/subscriptions', requireAdmin, async (req: AuthedRequest, res) => {
  if (isSupabaseEnabled()) {
    const client = hasServiceRoleKey() ? getSupabaseAdmin() : dbClientForRequest(req);
    const [subsRes, profsRes] = await Promise.all([
      client.from('subscriptions').select('*').order('created_at', { ascending: false }),
      client.from('profiles').select('id, full_name, email, college, subscription_expires_at'),
    ]);
    if (subsRes.error) {
      handleSupabaseError(subsRes.error, res, 'Unable to load payment queue.');
      return;
    }
    const profMap = new Map<string, { full_name: string; email: string; college: string; subscription_expires_at: string | null }>();
    for (const p of profsRes.data || []) {
      profMap.set(String(p.id), {
        full_name: String(p.full_name || ''),
        email: String(p.email || ''),
        college: String(p.college || ''),
        subscription_expires_at: p.subscription_expires_at ? String(p.subscription_expires_at) : null,
      });
    }
    const items = ((subsRes.data || []) as SubscriptionRecord[])
      .sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (a.status !== 'pending' && b.status === 'pending') return 1;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      })
      .map((s) => {
        const candidate = profMap.get(s.user_id);
        return {
          ...s,
          amount: Number(s.amount || 0),
          candidate_name: candidate?.full_name || 'Unknown Candidate',
          candidate_email: candidate?.email || '',
          candidate_college: candidate?.college || '',
          current_expires_at: candidate?.subscription_expires_at || null,
        };
      });
    res.json({ subscriptions: items });
    return;
  }

  const db = getDb();
  const items = db.subscriptions
    .slice()
    .sort((a, b) => {
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (a.status !== 'pending' && b.status === 'pending') return 1;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    })
    .map((s) => {
      const candidate = db.profiles.find((p) => p.id === s.user_id);
      return {
        ...s,
        candidate_name: candidate?.full_name || 'Unknown Candidate',
        candidate_email: candidate?.email || '',
        candidate_college: candidate?.college || '',
        current_expires_at: candidate?.subscription_expires_at || null,
      };
    });
  res.json({ subscriptions: items });
});

app.post('/api/admin/subscriptions/:id/approve', requireAdmin, asyncHandler(async (req: AuthedRequest, res) => {
  if (isSupabaseEnabled()) {
    const client = hasServiceRoleKey() ? getSupabaseAdmin() : dbClientForRequest(req);
    if (!hasServiceRoleKey() && req.authMode === 'supabase') {
      const { data, error } = await client.rpc('approve_subscription', {
        p_subscription_id: req.params.id,
      });
      if (error) {
        handleSupabaseError(error, res, 'Unable to approve subscription.');
        return;
      }
      res.json({ subscription: data });
      return;
    }

    // Conditional state transition guarantees a subscription can only be approved once
    const { data: updatedSub, error: subErr } = await client
      .from('subscriptions')
      .update({ status: 'active', reviewed_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .eq('status', 'pending')
      .select('*')
      .maybeSingle();

    if (subErr) {
      handleSupabaseError(subErr, res, 'Unable to update subscription status.');
      return;
    }
    if (!updatedSub) {
      res.status(409).json({ error: 'Pending subscription request not found (may already be reviewed).' });
      return;
    }

    const { data: profile, error: profErr } = await client
      .from('profiles')
      .select('*')
      .eq('id', updatedSub.user_id)
      .maybeSingle();
    if (profErr || !profile) {
      res.status(404).json({ error: 'Candidate profile not found.' });
      return;
    }

    const currentExpiry = profile.subscription_expires_at
      ? new Date(profile.subscription_expires_at).getTime()
      : 0;
    const baseMs = Math.max(currentExpiry, Date.now());
    const newExpiry = new Date(baseMs + Number(updatedSub.duration_days || 30) * 86400000).toISOString();

    const { data: updatedProf, error: upProfErr } = await client
      .from('profiles')
      .update({ is_subscribed: true, subscription_expires_at: newExpiry })
      .eq('id', profile.id)
      .select('*')
      .single();

    if (upProfErr) {
      handleSupabaseError(upProfErr, res, 'Subscription updated, but failed to extend expiry.');
      return;
    }

    res.json({ subscription: updatedSub, profile: toPublicProfile(normalizeProfileRow(updatedProf)) });
    return;
  }

  const db = getDb();
  const sub = db.subscriptions.find((s) => s.id === req.params.id);
  if (!sub) {
    res.status(404).json({ error: 'Subscription request not found.' });
    return;
  }
  if (sub.status !== 'pending') {
    res.status(409).json({ error: 'Only pending requests can be approved.' });
    return;
  }

  const profile = db.profiles.find((p) => p.id === sub.user_id);
  if (!profile) {
    res.status(404).json({ error: 'Candidate profile not found.' });
    return;
  }

  sub.status = 'active';
  sub.reviewed_at = new Date().toISOString();

  const currentExpiry = profile.subscription_expires_at
    ? new Date(profile.subscription_expires_at).getTime()
    : 0;
  const baseMs = Math.max(currentExpiry, Date.now());
  profile.is_subscribed = true;
  profile.subscription_expires_at = new Date(baseMs + sub.duration_days * 86400000).toISOString();

  saveDb(db);
  res.json({ subscription: sub, profile: toPublicProfile(profile) });
}));

app.post('/api/admin/subscriptions/:id/reject', requireAdmin, asyncHandler(async (req: AuthedRequest, res) => {
  if (isSupabaseEnabled()) {
    const client = hasServiceRoleKey() ? getSupabaseAdmin() : dbClientForRequest(req);
    const { data, error } = await client
      .from('subscriptions')
      .update({ status: 'rejected', reviewed_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .eq('status', 'pending')
      .select('*')
      .maybeSingle();
    if (error) {
      handleSupabaseError(error, res, 'Unable to reject subscription.');
      return;
    }
    if (!data) {
      res.status(409).json({ error: 'Pending subscription request not found.' });
      return;
    }
    res.json({ subscription: data });
    return;
  }

  const db = getDb();
  const sub = db.subscriptions.find((s) => s.id === req.params.id);
  if (!sub) {
    res.status(404).json({ error: 'Subscription request not found.' });
    return;
  }
  if (sub.status !== 'pending') {
    res.status(409).json({ error: 'Only pending requests can be rejected.' });
    return;
  }

  sub.status = 'rejected';
  sub.reviewed_at = new Date().toISOString();
  saveDb(db);
  res.json({ subscription: sub });
}));

// -----------------------------------------------------------------------------
// Unknown API Route & JSON Error Handler
// -----------------------------------------------------------------------------

app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

export function attachApiErrorHandlers(targetApp: express.Express = app) {
  targetApp.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const syntaxErr = err as { type?: string; status?: number; message?: string };
    if (syntaxErr?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    if (syntaxErr?.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request payload is too large.' });
      return;
    }
    console.error(`[API Error] ${req.method} ${req.path}:`, err);
    res.status(syntaxErr?.status && syntaxErr.status >= 400 && syntaxErr.status < 600 ? syntaxErr.status : 500).json({
      error: 'Internal server error.',
    });
  });
}

export default app;
