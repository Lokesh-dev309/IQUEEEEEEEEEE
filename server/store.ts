import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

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

export interface ProfileRecord {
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
  password_hash: string; // scrypt salt:hash; empty for non-loginable seed profiles
  created_at: string;
}

export interface JobRecord {
  id: string;
  title: string;
  display_company: string;
  real_company_name: string;
  hr_contact: string;
  commission_fee: number;
  commission_status: CommissionStatus;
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

export interface ApplicationRecord {
  id: string;
  job_id: string;
  user_id: string;
  screening_answer: string | null;
  status: ApplicationStatus;
  admin_notes: string | null;
  created_at: string;
}

export interface SubscriptionRecord {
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
}

export interface DatabaseState {
  adminClaimed: boolean;
  profiles: ProfileRecord[];
  jobs: JobRecord[];
  applications: ApplicationRecord[];
  subscriptions: SubscriptionRecord[];
}

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

export const DATA_DIR = IS_SERVERLESS
  ? path.resolve(os.tmpdir(), 'vetteddesk-data')
  : path.resolve(process.cwd(), 'data');
export const DB_FILE = path.resolve(DATA_DIR, 'store.json');
export const STORAGE_DIR = IS_SERVERLESS
  ? path.resolve(os.tmpdir(), 'vetteddesk-storage')
  : path.resolve(process.cwd(), 'storage');
export const RESUMES_DIR = path.resolve(STORAGE_DIR, 'resumes');
export const SCREENSHOTS_DIR = path.resolve(STORAGE_DIR, 'screenshots');

export function ensureDirectories() {
  for (const dir of [DATA_DIR, STORAGE_DIR, RESUMES_DIR, SCREENSHOTS_DIR]) {
    try {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    } catch {
      // Read-only filesystem (e.g., serverless cold start when using Supabase)
    }
  }
}

export function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function resolveSafePath(baseDir: string, relativePath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relativePath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Invalid file path');
  }
  return resolvedTarget;
}

export function createMinimalSamplePdf(name: string, subtitle: string, skills: string[]): Buffer {
  const cleanText = (s: string) => s.replace(/[()\\]/g, '').replace(/[^\x20-\x7E]/g, '');
  const lines = [
    `BT`,
    `/F1 18 Tf`,
    `54 740 Td`,
    `(${cleanText(name)}) Tj`,
    `/F1 11 Tf`,
    `0 -22 Td`,
    `(${cleanText(subtitle)}) Tj`,
    `0 -28 Td`,
    `(Core Skills: ${cleanText(skills.join(', '))}) Tj`,
    `0 -24 Td`,
    `(Sample candidate dossier generated for VettedDesk preview.) Tj`,
    `0 -18 Td`,
    `(Students upload their own verified PDF resumes up to 2MB on /profile.) Tj`,
    `ET`,
  ].join('\n');

  const objects = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
    `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`,
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >>\nendobj\n`,
    `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`,
    `5 0 obj\n<< /Length ${Buffer.byteLength(lines, 'utf8')} >>\nstream\n${lines}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += `0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

function buildInitialSeed(): DatabaseState {
  const now = Date.now();
  const daysAgo = (d: number) => new Date(now - d * 86400000).toISOString();
  const daysFromNow = (d: number) => new Date(now + d * 86400000).toISOString();

  const jobs: JobRecord[] = [
    {
      id: 'job-rn-fintech',
      title: 'React Native Intern',
      display_company: 'Series A Consumer Fintech',
      real_company_name: 'KovaiPay Technologies',
      hr_contact: 'Ananya Deshmukh <ananya@kovaipay.example>',
      commission_fee: 18000,
      commission_status: 'pending',
      location: 'Bengaluru',
      work_mode: 'Hybrid',
      stipend: '₹35,000 / mo',
      duration: '6 Months',
      description:
        'Work directly with the founding mobile team to ship biometric onboarding, instant ledger animations, and offline retry queues for our iOS and Android UPI app serving 420k monthly users.',
      required_skills: ['React Native', 'TypeScript', 'Redux', 'REST APIs'],
      screening_question: 'Share a mobile flow or animation you built and how you handled slow networks.',
      status: 'open',
      created_at: daysAgo(1),
    },
    {
      id: 'job-fs-saas',
      title: 'Full-Stack Engineering Intern',
      display_company: 'Profitable B2B Logistics SaaS',
      real_company_name: 'FreightGrid Systems',
      hr_contact: 'Rohan Kulkarni <rohan@freightgrid.example>',
      commission_fee: 22000,
      commission_status: 'invoiced',
      location: 'Remote (India)',
      work_mode: 'Remote',
      stipend: '₹40,000 / mo',
      duration: '6 Months',
      description:
        'Build shipment tracking dashboards, webhook ingestion workers, and PostgreSQL reporting views alongside senior staff engineers. High PPO conversion rate across the last three cohorts.',
      required_skills: ['Next.js', 'TypeScript', 'PostgreSQL', 'Node.js'],
      screening_question: 'Describe one slow SQL query or API endpoint you optimized and the measurable result.',
      status: 'open',
      created_at: daysAgo(2),
    },
    {
      id: 'job-ml-health',
      title: 'Applied ML & Python Intern',
      display_company: 'VC-Backed Health Diagnostics Lab',
      real_company_name: 'MedLens Diagnostics',
      hr_contact: 'Dr. Kavita Rao <kavita@medlens.example>',
      commission_fee: 25000,
      commission_status: 'pending',
      location: 'Hyderabad',
      work_mode: 'Onsite',
      stipend: '₹45,000 / mo',
      duration: '4 Months',
      description:
        'Evaluate clinical document extraction pipelines, fine-tune compact vision models for lab report parsing, and automate regression benchmarks in Python.',
      required_skills: ['Python', 'PyTorch', 'FastAPI', 'SQL'],
      screening_question: 'What is a real dataset or ML model you evaluated, and what failure mode surprised you?',
      status: 'open',
      created_at: daysAgo(4),
    },
    {
      id: 'job-pd-climate',
      title: 'Product Design Intern',
      display_company: 'Growth-Stage Climate Analytics Startup',
      real_company_name: 'CanopyGrid Energy',
      hr_contact: 'Meera Nair <meera@canopygrid.example>',
      commission_fee: 15000,
      commission_status: 'paid',
      location: 'Remote (India)',
      work_mode: 'Remote',
      stipend: '₹28,000 / mo',
      duration: '3 Months',
      description:
        'Partner with product managers to simplify solar fleet telemetry workflows, refine our Figma component library, and run moderated usability sessions with enterprise facility managers.',
      required_skills: ['Figma', 'Design Systems', 'Prototyping', 'UX Research'],
      screening_question: 'Paste a link to one product screen you redesigned and explain the trade-off you made.',
      status: 'open',
      created_at: daysAgo(5),
    },
    {
      id: 'job-be-devtools',
      title: 'Backend Platform Intern',
      display_company: 'Developer Infrastructure Company',
      real_company_name: 'TracePort Cloud',
      hr_contact: 'Siddharth Menon <sid@traceport.example>',
      commission_fee: 24000,
      commission_status: 'pending',
      location: 'Pune',
      work_mode: 'Hybrid',
      stipend: '₹38,000 / mo',
      duration: '6 Months',
      description:
        'Contribute to Go/Node ingestion gateways, OpenTelemetry exporters, and rate-limiting middleware processing 12k events per second.',
      required_skills: ['Node.js', 'Go', 'Docker', 'PostgreSQL'],
      screening_question: 'Explain a race condition, timeout, or retry bug you encountered and how you fixed it.',
      status: 'open',
      created_at: daysAgo(6),
    },
    {
      id: 'job-da-commerce',
      title: 'Data Analytics Intern',
      display_company: 'D2C Consumer Apparel Brand',
      real_company_name: 'LoomHouse Retail',
      hr_contact: 'Neha Verma <neha@loomhouse.example>',
      commission_fee: 12000,
      commission_status: 'invoiced',
      location: 'Mumbai',
      work_mode: 'Onsite',
      stipend: '₹25,000 / mo',
      duration: '4 Months',
      description:
        'Own weekly cohort retention notebooks, inventory reorder forecasts, and attribution models directly supporting the growth and merchandising leads.',
      required_skills: ['SQL', 'Python', 'Excel', 'Looker'],
      screening_question: 'How would you investigate a sudden 15% dip in checkout conversion week-over-week?',
      status: 'closed',
      created_at: daysAgo(12),
    },
  ];

  const profiles: ProfileRecord[] = [
    {
      id: 'cand-aarav',
      full_name: 'Aarav Sharma',
      email: 'aarav.sharma@nit-demo.edu',
      phone: '+91 98201 44120',
      role: 'user',
      college: 'NIT Surathkal',
      degree: 'B.Tech Computer Science',
      grad_year: 2027,
      cgpa: 8.94,
      skills: ['React Native', 'TypeScript', 'Node.js', 'PostgreSQL', 'Redux'],
      preferred_role: 'Mobile & Full-Stack Intern',
      github_url: 'https://github.com/example-aarav',
      linkedin_url: 'https://linkedin.com/in/example-aarav',
      portfolio_url: 'https://example.com/aarav',
      resume_path: 'cand-aarav/resume.pdf',
      is_subscribed: true,
      subscription_expires_at: daysFromNow(74),
      password_hash: '',
      created_at: daysAgo(18),
    },
    {
      id: 'cand-diya',
      full_name: 'Diya Patel',
      email: 'diya.patel@bits-demo.edu',
      phone: '+91 97112 88301',
      role: 'user',
      college: 'BITS Pilani',
      degree: 'B.E. Electronics & CS',
      grad_year: 2026,
      cgpa: 9.18,
      skills: ['Next.js', 'TypeScript', 'PostgreSQL', 'Node.js', 'Docker'],
      preferred_role: 'Full-Stack Engineering Intern',
      github_url: 'https://github.com/example-diya',
      linkedin_url: 'https://linkedin.com/in/example-diya',
      portfolio_url: 'https://example.com/diya',
      resume_path: 'cand-diya/resume.pdf',
      is_subscribed: true,
      subscription_expires_at: daysFromNow(22),
      password_hash: '',
      created_at: daysAgo(15),
    },
    {
      id: 'cand-kabir',
      full_name: 'Kabir Iyer',
      email: 'kabir.iyer@iiit-demo.edu',
      phone: '+91 99004 51209',
      role: 'user',
      college: 'IIIT Hyderabad',
      degree: 'B.Tech AI & Data Science',
      grad_year: 2027,
      cgpa: 8.62,
      skills: ['Python', 'PyTorch', 'FastAPI', 'SQL', 'Docker'],
      preferred_role: 'Applied ML Intern',
      github_url: 'https://github.com/example-kabir',
      linkedin_url: 'https://linkedin.com/in/example-kabir',
      portfolio_url: '',
      resume_path: 'cand-kabir/resume.pdf',
      is_subscribed: false,
      subscription_expires_at: null,
      password_hash: '',
      created_at: daysAgo(3),
    },
    {
      id: 'cand-ishita',
      full_name: 'Ishita Bose',
      email: 'ishita.bose@nid-demo.edu',
      phone: '+91 98300 77614',
      role: 'user',
      college: 'NID Ahmedabad',
      degree: 'B.Des Interaction Design',
      grad_year: 2026,
      cgpa: 8.85,
      skills: ['Figma', 'Design Systems', 'Prototyping', 'UX Research'],
      preferred_role: 'Product Design Intern',
      github_url: '',
      linkedin_url: 'https://linkedin.com/in/example-ishita',
      portfolio_url: 'https://example.com/ishita',
      resume_path: 'cand-ishita/resume.pdf',
      is_subscribed: true,
      subscription_expires_at: daysFromNow(61),
      password_hash: '',
      created_at: daysAgo(21),
    },
    {
      id: 'cand-vikram',
      full_name: 'Vikram Joshi',
      email: 'vikram.joshi@dtu-demo.edu',
      phone: '+91 98119 30542',
      role: 'user',
      college: 'DTU Delhi',
      degree: 'B.Tech Software Engineering',
      grad_year: 2027,
      cgpa: 8.12,
      skills: ['Node.js', 'Go', 'PostgreSQL', 'SQL', 'REST APIs'],
      preferred_role: 'Backend Intern',
      github_url: 'https://github.com/example-vikram',
      linkedin_url: 'https://linkedin.com/in/example-vikram',
      portfolio_url: '',
      resume_path: 'cand-vikram/resume.pdf',
      is_subscribed: false,
      subscription_expires_at: null,
      password_hash: '',
      created_at: daysAgo(2),
    },
  ];

  // Generate sample PDF files for seeded candidates so signed URL preview works immediately
  ensureDirectories();
  for (const p of profiles) {
    if (p.resume_path) {
      const target = resolveSafePath(RESUMES_DIR, p.resume_path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (!fs.existsSync(target)) {
        fs.writeFileSync(
          target,
          createMinimalSamplePdf(p.full_name, `${p.degree} — ${p.college} (${p.grad_year}) · CGPA ${p.cgpa}`, p.skills)
        );
      }
    }
  }

  const applications: ApplicationRecord[] = [
    {
      id: 'app-1',
      job_id: 'job-rn-fintech',
      user_id: 'cand-aarav',
      screening_answer:
        'Built an offline-first expense splitter in React Native with optimistic MMKV queues and exponential backoff when switching from Wi-Fi to 3G.',
      status: 'shortlisted',
      admin_notes: 'Strong RN animation samples; ready to batch for KovaiPay Friday review.',
      created_at: daysAgo(1),
    },
    {
      id: 'app-2',
      job_id: 'job-fs-saas',
      user_id: 'cand-diya',
      screening_answer:
        'Added a composite partial index on `(tenant_id, status, created_at)` and eliminated an N+1 join, cutting p95 dashboard latency from 1.8s to 140ms.',
      status: 'forwarded',
      admin_notes: 'Forwarded resume + notes to Rohan on Tuesday.',
      created_at: daysAgo(2),
    },
    {
      id: 'app-3',
      job_id: 'job-fs-saas',
      user_id: 'cand-aarav',
      screening_answer:
        'Replaced repeated OFFSET pagination with keyset cursors on a 2M-row activity feed table.',
      status: 'interviewing',
      admin_notes: 'Technical round scheduled for Thursday 4:00 PM IST.',
      created_at: daysAgo(2),
    },
    {
      id: 'app-4',
      job_id: 'job-pd-climate',
      user_id: 'cand-ishita',
      screening_answer:
        'Redesigned a multi-site alert triage screen; consolidated 6 status colors into 3 semantic bands paired with clear action copy.',
      status: 'hired',
      admin_notes: 'Offer signed. Invoice #VD-2026-014 settled.',
      created_at: daysAgo(4),
    },
  ];

  const subscriptions: SubscriptionRecord[] = [
    {
      id: 'sub-1',
      user_id: 'cand-kabir',
      plan_name: 'Annual',
      duration_days: 365,
      amount: 500,
      payment_provider: 'manual_upi',
      utr_reference: '435689104221',
      screenshot_path: null,
      status: 'pending',
      reviewed_at: null,
      created_at: daysAgo(1),
    },
    {
      id: 'sub-2',
      user_id: 'cand-vikram',
      plan_name: 'Monthly',
      duration_days: 30,
      amount: 50,
      payment_provider: 'manual_upi',
      utr_reference: '435712098443',
      screenshot_path: null,
      status: 'pending',
      reviewed_at: null,
      created_at: daysAgo(0),
    },
    {
      id: 'sub-3',
      user_id: 'cand-aarav',
      plan_name: 'Annual',
      duration_days: 365,
      amount: 500,
      payment_provider: 'manual_upi',
      utr_reference: '431209887312',
      screenshot_path: null,
      status: 'active',
      reviewed_at: daysAgo(16),
      created_at: daysAgo(16),
    },
  ];

  return {
    adminClaimed: false,
    profiles,
    jobs,
    applications,
    subscriptions,
  };
}

let cachedState: DatabaseState | null = null;

export function getDb(): DatabaseState {
  ensureDirectories();
  if (cachedState) return cachedState;
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      cachedState = JSON.parse(raw) as DatabaseState;
      return cachedState;
    } catch {
      // If corrupted, re-initialize cleanly
    }
  }
  cachedState = buildInitialSeed();
  saveDb(cachedState);
  return cachedState;
}

export function saveDb(state: DatabaseState) {
  ensureDirectories();
  const tmpFile = `${DB_FILE}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
  cachedState = state;
}

export function toPublicProfile(profile: ProfileRecord) {
  const { password_hash: _pw, ...safe } = profile;
  return safe;
}

export function toPublicJob(job: JobRecord) {
  return {
    id: job.id,
    title: job.title,
    display_company: job.display_company,
    location: job.location,
    work_mode: job.work_mode,
    stipend: job.stipend,
    duration: job.duration,
    description: job.description,
    required_skills: job.required_skills,
    screening_question: job.screening_question,
    status: job.status,
    created_at: job.created_at,
  };
}

export function isSubscriptionActive(profile: ProfileRecord): boolean {
  if (!profile.is_subscribed) return false;
  if (!profile.subscription_expires_at) return true;
  return new Date(profile.subscription_expires_at).getTime() > Date.now();
}
