-- =============================================================================
-- VettedDesk — Curated Internship & Job Placement Board
-- Complete Supabase PostgreSQL Schema, RLS Policies, Triggers & Storage Setup
-- Free-tier compatible: 1 private Storage bucket ("resumes", PDF <= 2MB)
-- =============================================================================

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. TABLES
-- -----------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  phone text default '',
  role text not null default 'user' check (role in ('user', 'admin')),
  college text default '',
  degree text default '',
  grad_year int check (grad_year is null or (grad_year >= 2020 and grad_year <= 2035)),
  cgpa numeric(4,2) check (cgpa is null or (cgpa >= 0 and cgpa <= 10)),
  skills text[] not null default '{}',
  preferred_role text default '',
  github_url text default '',
  linkedin_url text default '',
  portfolio_url text default '',
  resume_path text default '',
  is_subscribed boolean not null default false,
  subscription_expires_at timestamptz null,
  created_at timestamptz not null default now()
);

create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  display_company text not null,
  -- ADMIN ONLY columns (never exposed via public_jobs view)
  real_company_name text not null,
  hr_contact text not null,
  commission_fee numeric(12,2) not null default 0 check (commission_fee >= 0),
  commission_status text not null default 'pending' check (commission_status in ('pending', 'invoiced', 'paid')),
  -- Public listing details
  location text not null,
  work_mode text not null check (work_mode in ('Remote', 'Onsite', 'Hybrid')),
  stipend text not null,
  duration text not null,
  description text not null,
  required_skills text[] not null default '{}',
  screening_question text null,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now()
);

create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  screening_answer text null,
  status text not null default 'interested' check (
    status in ('interested', 'shortlisted', 'forwarded', 'interviewing', 'hired', 'rejected')
  ),
  admin_notes text null,
  created_at timestamptz not null default now(),
  constraint applications_job_user_unique unique (job_id, user_id)
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_name text not null check (plan_name in ('Monthly', 'Annual', 'Quarterly')),
  duration_days int not null check (duration_days in (30, 90, 365)),
  amount numeric(10,2) not null check (amount > 0),
  payment_provider text not null default 'manual_upi',
  utr_reference text not null,
  screenshot_path text null,
  provider_payment_id text null,
  status text not null default 'pending' check (status in ('pending', 'active', 'rejected', 'expired')),
  reviewed_at timestamptz null,
  created_at timestamptz not null default now()
);

-- Idempotent migration for existing databases moving from Quarterly (90d) to Annual (365d)
alter table public.subscriptions drop constraint if exists subscriptions_plan_name_check;
alter table public.subscriptions add constraint subscriptions_plan_name_check
  check (plan_name in ('Monthly', 'Annual', 'Quarterly'));
alter table public.subscriptions drop constraint if exists subscriptions_duration_days_check;
alter table public.subscriptions add constraint subscriptions_duration_days_check
  check (duration_days in (30, 90, 365));

-- Helpful indexes
create index if not exists idx_jobs_status_created on public.jobs(status, created_at desc);
create index if not exists idx_applications_job on public.applications(job_id);
create index if not exists idx_applications_user on public.applications(user_id);
create index if not exists idx_subscriptions_user on public.subscriptions(user_id);
create index if not exists idx_subscriptions_status on public.subscriptions(status);
create unique index if not exists idx_subscriptions_unique_utr
  on public.subscriptions (lower(utr_reference))
  where status in ('pending', 'active');

-- -----------------------------------------------------------------------------
-- 2. HELPER FUNCTIONS & TRIGGERS
-- -----------------------------------------------------------------------------

-- Security-definer helper to avoid recursive RLS lookups on profiles
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

-- Auto-create a profiles row whenever a new auth.users row is created
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role, is_subscribed)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(coalesce(new.email, ''), '@', 1)),
    'user',
    false
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Prevent non-admin users from mutating protected privilege columns on profiles
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    new.role := old.role;
    new.is_subscribed := old.is_subscribed;
    new.subscription_expires_at := old.subscription_expires_at;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_columns on public.profiles;
create trigger trg_protect_profile_columns
  before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- Atomic admin RPC to approve a UPI payment request and extend subscription
create or replace function public.approve_subscription(p_subscription_id uuid)
returns public.subscriptions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub public.subscriptions;
  v_base_time timestamptz;
begin
  if not public.is_admin() then
    raise exception 'Unauthorized: admin access required';
  end if;

  select * into v_sub
  from public.subscriptions
  where id = p_subscription_id
  for update;

  if not found then
    raise exception 'Subscription request not found';
  end if;

  if v_sub.status <> 'pending' then
    raise exception 'Only pending subscriptions can be approved';
  end if;

  update public.subscriptions
  set status = 'active', reviewed_at = now()
  where id = p_subscription_id
  returning * into v_sub;

  select greatest(coalesce(subscription_expires_at, now()), now())
  into v_base_time
  from public.profiles
  where id = v_sub.user_id;

  update public.profiles
  set
    is_subscribed = true,
    subscription_expires_at = v_base_time + make_interval(days => v_sub.duration_days)
  where id = v_sub.user_id;

  return v_sub;
end;
$$;

-- Admin-only RPC to fetch jobs including private agency columns
create or replace function public.get_admin_jobs()
returns setof public.jobs
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Unauthorized: admin access required';
  end if;
  return query select * from public.jobs order by created_at desc;
end;
$$;

grant execute on function public.get_admin_jobs() to authenticated;
grant execute on function public.approve_subscription(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. PUBLIC BLIND JOBS VIEW (Omits Admin-Only Columns)
-- -----------------------------------------------------------------------------

drop view if exists public.public_jobs;
create view public.public_jobs as
select
  id,
  title,
  display_company,
  location,
  work_mode,
  stipend,
  duration,
  description,
  required_skills,
  screening_question,
  status,
  created_at
from public.jobs
where status = 'open';

grant select on public.public_jobs to anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (RLS) POLICIES
-- -----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.jobs enable row level security;
alter table public.applications enable row level security;
alter table public.subscriptions enable row level security;

-- Explicit table/schema grants (prevents "permission denied for table ..." errors)
grant usage on schema public to anon, authenticated, service_role;
grant all privileges on table public.profiles to service_role;
grant all privileges on table public.jobs to service_role;
grant all privileges on table public.applications to service_role;
grant all privileges on table public.subscriptions to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

grant select, update on table public.profiles to authenticated;
grant select, insert on table public.applications to authenticated;
grant update, delete on table public.applications to authenticated;
grant select, insert on table public.subscriptions to authenticated;
grant update, delete on table public.subscriptions to authenticated;
grant insert, update, delete on table public.jobs to authenticated;

-- Revoke direct select on admin-only columns of public.jobs from anon/authenticated
-- (Admins fetch private columns via public.get_admin_jobs() or server service_role)
revoke select on public.jobs from anon, authenticated;
grant select (
  id, title, display_company, location, work_mode, stipend,
  duration, description, required_skills, screening_question, status, created_at
) on public.jobs to anon, authenticated;

-- Profiles
drop policy if exists "Users read own profile" on public.profiles;
create policy "Users read own profile"
  on public.profiles for select
  using (auth.uid() = id or public.is_admin());

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile"
  on public.profiles for update
  using (auth.uid() = id or public.is_admin())
  with check (auth.uid() = id or public.is_admin());

drop policy if exists "Admins delete profiles" on public.profiles;
create policy "Admins delete profiles"
  on public.profiles for delete
  using (public.is_admin());

-- Jobs (Regular users can only read open jobs; admin-only columns revoked above)
drop policy if exists "Anyone reads open blind jobs" on public.jobs;
create policy "Anyone reads open blind jobs"
  on public.jobs for select
  using (status = 'open' or public.is_admin());

drop policy if exists "Admins insert jobs" on public.jobs;
create policy "Admins insert jobs"
  on public.jobs for insert
  with check (public.is_admin());

drop policy if exists "Admins update jobs" on public.jobs;
create policy "Admins update jobs"
  on public.jobs for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins delete jobs" on public.jobs;
create policy "Admins delete jobs"
  on public.jobs for delete
  using (public.is_admin());

-- Applications (Require active subscription & resume path to apply)
drop policy if exists "Users read own applications" on public.applications;
create policy "Users read own applications"
  on public.applications for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Subscribed users insert own application" on public.applications;
create policy "Subscribed users insert own application"
  on public.applications for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.is_subscribed = true
        and (p.subscription_expires_at is null or p.subscription_expires_at > now())
        and coalesce(p.resume_path, '') <> ''
    )
    and exists (
      select 1 from public.jobs j
      where j.id = job_id and j.status = 'open'
    )
  );

drop policy if exists "Admins update applications" on public.applications;
create policy "Admins update applications"
  on public.applications for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins delete applications" on public.applications;
create policy "Admins delete applications"
  on public.applications for delete
  using (public.is_admin());

-- Subscriptions
drop policy if exists "Users read own subscriptions" on public.subscriptions;
create policy "Users read own subscriptions"
  on public.subscriptions for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Users insert own pending subscription" on public.subscriptions;
create policy "Users insert own pending subscription"
  on public.subscriptions for insert
  with check (
    auth.uid() = user_id
    and status = 'pending'
    and amount > 0
  );

drop policy if exists "Admins update subscriptions" on public.subscriptions;
create policy "Admins update subscriptions"
  on public.subscriptions for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins delete subscriptions" on public.subscriptions;
create policy "Admins delete subscriptions"
  on public.subscriptions for delete
  using (public.is_admin());

-- -----------------------------------------------------------------------------
-- 5. SUPABASE STORAGE: Private `resumes` bucket (PDF only, max 2MB)
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('resumes', 'resumes', false, 2097152, array['application/pdf'])
on conflict (id) do update set
  public = false,
  file_size_limit = 2097152,
  allowed_mime_types = array['application/pdf'];

drop policy if exists "Users upload own resume PDF" on storage.objects;
create policy "Users upload own resume PDF"
  on storage.objects for insert
  with check (
    bucket_id = 'resumes'
    and auth.uid()::text = (storage.foldername(name))[1]
    and lower(name) like '%.pdf'
  );

drop policy if exists "Users update own resume PDF" on storage.objects;
create policy "Users update own resume PDF"
  on storage.objects for update
  using (
    bucket_id = 'resumes'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

drop policy if exists "Owner or admin reads resume PDF" on storage.objects;
create policy "Owner or admin reads resume PDF"
  on storage.objects for select
  using (
    bucket_id = 'resumes'
    and (
      auth.uid()::text = (storage.foldername(name))[1]
      or public.is_admin()
    )
  );

drop policy if exists "Owner or admin deletes resume PDF" on storage.objects;
create policy "Owner or admin deletes resume PDF"
  on storage.objects for delete
  using (
    bucket_id = 'resumes'
    and (
      auth.uid()::text = (storage.foldername(name))[1]
      or public.is_admin()
    )
  );
