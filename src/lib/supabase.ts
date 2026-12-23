import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Supabase Client (Free-tier compatible setup).
 * Once VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are added to your environment
 * and supabase/schema.sql has been executed, this client connects directly to
 * Supabase Auth, PostgreSQL (with RLS + public_jobs view), and the private
 * "resumes" Storage bucket.
 */
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;
