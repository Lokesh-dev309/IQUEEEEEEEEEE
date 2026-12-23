export type UserRole = 'user' | 'admin';
export type WorkMode = 'Remote' | 'Onsite' | 'Hybrid';
export type JobStatus = 'open' | 'closed';
export type CommissionStatus = 'pending' | 'invoiced' | 'paid';
export type ApplicationStatus =
  | 'interested'
  | 'shortlisted'
  | 'forwarded'
  | 'interviewing'
  | 'hired'
  | 'rejected';
export type SubscriptionStatus = 'pending' | 'active' | 'rejected' | 'expired';
export type PlanName = 'Monthly' | 'Annual';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role: UserRole;
  college: string;
  degree: string;
  grad_year: number | null;
  cgpa: number | null;
  skills: string[];
  preferred_role: string;
  github_url: string;
  linkedin_url: string;
  portfolio_url: string;
  resume_path: string;
  is_subscribed: boolean;
  subscription_expires_at: string | null;
  created_at: string;
  application_count?: number;
  subscription_active?: boolean;
}

export interface PublicJob {
  id: string;
  title: string;
  display_company: string;
  location: string;
  work_mode: WorkMode;
  stipend: string;
  duration: string;
  description: string;
  required_skills: string[];
  screening_question: string | null;
  status: JobStatus;
  created_at: string;
}

export interface AdminJob extends PublicJob {
  real_company_name: string;
  hr_contact: string;
  commission_fee: number;
  commission_status: CommissionStatus;
  applicant_count?: number;
  shortlisted_count?: number;
}

export interface ApplicationItem {
  id: string;
  job_id: string;
  user_id: string;
  screening_answer: string | null;
  status: ApplicationStatus;
  admin_notes?: string | null;
  created_at: string;
  job?: PublicJob | null;
  candidate?: Profile | null;
  skill_match?: number;
}

export interface SubscriptionItem {
  id: string;
  user_id: string;
  plan_name: PlanName;
  duration_days: number;
  amount: number;
  payment_provider: string;
  utr_reference: string;
  screenshot_path: string | null;
  status: SubscriptionStatus;
  reviewed_at: string | null;
  created_at: string;
  candidate_name?: string;
  candidate_email?: string;
  candidate_college?: string;
  current_expires_at?: string | null;
}

export interface AppConfig {
  upiId: string;
  payeeName: string;
  plans: Record<PlanName, { amount: number; duration_days: number }>;
  supabaseConfigured: boolean;
  supabaseTablesReady?: boolean;
  supabaseMissingTables?: string[];
  supabaseServiceKeyConfigured?: boolean;
}

export function isProfileSubscribed(profile: Profile | null): boolean {
  if (!profile || !profile.is_subscribed) return false;
  if (!profile.subscription_expires_at) return true;
  return new Date(profile.subscription_expires_at).getTime() > Date.now();
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function isSafeHttpUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
