import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function getSupabaseEnv() {
  const url = (
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const anonKey = (
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, anonKey, serviceRoleKey };
}

export function isSupabaseEnabled(): boolean {
  const { url, anonKey } = getSupabaseEnv();
  return Boolean(url && anonKey);
}

export function hasServiceRoleKey(): boolean {
  const { url, serviceRoleKey } = getSupabaseEnv();
  return Boolean(url && serviceRoleKey);
}

let cachedAnon: SupabaseClient | null = null;
let cachedAdmin: SupabaseClient | null = null;
let cachedUrl = '';
let cachedAnonKey = '';
let cachedServiceKey = '';

export function getSupabaseAnon(): SupabaseClient {
  const { url, anonKey } = getSupabaseEnv();
  if (!url || !anonKey) {
    throw new Error('Supabase URL and anon key are not configured.');
  }
  if (cachedAnon && cachedUrl === url && cachedAnonKey === anonKey) {
    return cachedAnon;
  }
  cachedUrl = url;
  cachedAnonKey = anonKey;
  cachedAnon = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cachedAnon;
}

export function getSupabaseAdmin(): SupabaseClient {
  const { url, serviceRoleKey, anonKey } = getSupabaseEnv();
  if (!url || (!serviceRoleKey && !anonKey)) {
    throw new Error('Supabase credentials are not configured.');
  }
  if (serviceRoleKey) {
    if (cachedAdmin && cachedUrl === url && cachedServiceKey === serviceRoleKey) {
      return cachedAdmin;
    }
    cachedUrl = url;
    cachedServiceKey = serviceRoleKey;
    cachedAdmin = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    return cachedAdmin;
  }
  return getSupabaseAnon();
}

export function getSupabaseAsUser(accessToken: string): SupabaseClient {
  const { url, anonKey } = getSupabaseEnv();
  if (!url || !anonKey) {
    throw new Error('Supabase URL and anon key are not configured.');
  }
  return createClient(url, anonKey, {
    global: {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    Boolean(err.message && /could not find the table|relation .* does not exist/i.test(err.message))
  );
}

export async function checkSupabaseHealth() {
  const enabled = isSupabaseEnabled();
  const serviceRoleConfigured = hasServiceRoleKey();
  if (!enabled) {
    return {
      enabled: false,
      serviceRoleConfigured: false,
      tablesReady: false,
      missing: [] as string[],
      resumesBucketReady: false,
    };
  }

  const client = serviceRoleConfigured ? getSupabaseAdmin() : getSupabaseAnon();
  const tables = ['profiles', 'jobs', 'applications', 'subscriptions'];
  const missing: string[] = [];

  for (const table of tables) {
    const { error } = await client.from(table).select('id').limit(1);
    if (error && isMissingTableError(error)) {
      missing.push(table);
    }
  }

  let resumesBucketReady = true;
  if (serviceRoleConfigured) {
    const { data: buckets, error: bucketErr } = await client.storage.listBuckets();
    if (!bucketErr && Array.isArray(buckets)) {
      resumesBucketReady = buckets.some((b) => b.id === 'resumes' || b.name === 'resumes');
    }
  }

  return {
    enabled: true,
    serviceRoleConfigured,
    tablesReady: missing.length === 0,
    missing,
    resumesBucketReady,
  };
}
