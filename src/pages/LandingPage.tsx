import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, Check } from 'lucide-react';
import { PublicHeader } from '../components/Layout';
import { apiFetch } from '../lib/api';
import { formatINR, type PublicJob } from '../lib/types';
import { useAuth } from '../context/AuthContext';

const HERO_IMAGE = '/src/assets/images/hero_placement_desk_1798044334415.jpg';

export function LandingPage() {
  const { config } = useAuth();
  const location = useLocation();
  const [previewJobs, setPreviewJobs] = useState<PublicJob[]>([]);
  const [totalOpen, setTotalOpen] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [heroError, setHeroError] = useState(false);

  useEffect(() => {
    if (!location.hash) return;
    const id = location.hash.slice(1);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  }, [location.hash]);

  useEffect(() => {
    let active = true;
    apiFetch<{ jobs: PublicJob[]; totalOpen: number }>('/api/public/jobs?limit=3')
      .then((res) => {
        if (active) {
          setPreviewJobs(res.jobs);
          setTotalOpen(res.totalOpen);
        }
      })
      .catch(() => {
        if (active) setPreviewJobs([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const monthlyAmount = config?.plans.Monthly.amount ?? 50;
  const annualAmount = config?.plans.Annual.amount ?? 500;

  return (
    <div className="min-h-screen bg-[#F8F9FB] dark:bg-[#0B0F19] text-slate-900 dark:text-slate-100">
      <PublicHeader />

      <main>
        {/* Hero Split */}
        <section className="mx-auto max-w-6xl px-6 pt-14 pb-12 lg:pt-20 lg:pb-16">
          <div className="grid gap-10 lg:grid-cols-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Curated agency placement desk · Blind listings
              </p>
              <h1
                className="mt-4 font-display font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-[1.08]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', textWrap: 'balance' }}
              >
                Vetted internships, forwarded straight to hiring leads.
              </h1>
              <p className="mt-5 max-w-[54ch] text-base leading-relaxed text-slate-600 dark:text-slate-400">
                Every role is posted directly by our placement desk with verified stipends and real
                headcount. Company identities stay blind until we shortlist your profile and send
                your dossier to HR.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <Link
                  to="/signup"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap"
                >
                  Create student account
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <a
                  href="#roles"
                  className="text-sm font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 underline underline-offset-4 decoration-slate-300 dark:decoration-slate-700 whitespace-nowrap"
                >
                  Browse open roles
                </a>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[280px] lg:min-h-[380px] w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-800">
                {!heroError ? (
                  <img
                    src={HERO_IMAGE}
                    alt="Placement advisor reviewing candidate dossiers in a bright architectural office"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroError(true)}
                    className="h-full w-full object-cover object-center"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 p-8 text-center">
                    <p className="font-display text-xl font-semibold text-slate-700 dark:text-slate-200">
                      VettedDesk Placement Studio
                    </p>
                    <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                      Direct shortlisting to verified engineering and design teams.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 4-column summary strip */}
          <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 border-y border-slate-200 dark:border-slate-800 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
            {[
              { label: 'Active blind openings', value: loading ? '—' : String(totalOpen) },
              { label: 'Resume file limit', value: '2 MB PDF' },
              { label: 'Shortlist turnaround', value: '48 hrs' },
              { label: 'Membership starts at', value: `${formatINR(monthlyAmount)} / mo` },
            ].map((item) => (
              <div key={item.label} className="px-4 py-6 first:pl-0 last:pr-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">{item.label}</p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {item.value}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="scroll-mt-24 mx-auto max-w-6xl px-6 py-16">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              How the agency model works
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-slate-600 dark:text-slate-400">
              No cold-email black holes or public spam boards. Students apply once per curated role;
              our desk screens, compiles, and forwards the shortlist directly to HR.
            </p>
          </div>

          <div className="mt-10 grid gap-8 md:grid-cols-3">
            {[
              {
                title: '01. Complete your dossier',
                body: 'Add your college, CGPA, verified skills, GitHub/Portfolio links, and upload one crisp PDF resume (under 2 MB) stored in a private bucket.',
              },
              {
                title: '02. Express interest on blind roles',
                body: 'Active subscribers unlock the "I’m Interested" button across all curated roles, answering one focused screening question per opportunity.',
              },
              {
                title: '03. Track every shortlist stage',
                body: 'Our placement admins review your resume via signed links, shortlist top matches, forward batches to HR, and update your tracker live.',
              },
            ].map((step) => (
              <div
                key={step.title}
                className="border-t border-slate-300 dark:border-slate-700 pt-5"
              >
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  {step.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  {step.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Blind Listings Preview */}
        <section id="roles" className="scroll-mt-24 mx-auto max-w-6xl px-6 py-14">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Sample open roles
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                Employer identities and HR contacts remain confidential until shortlisting.
              </p>
            </div>
            <Link
              to="/signup"
              className="text-sm font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              View full board after signup
            </Link>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900 border-x border-b border-slate-200 dark:border-slate-800 rounded-b-xl">
            {loading ? (
              Array.from({ length: 3 }).map((_, idx) => (
                <div key={idx} className="p-6 animate-pulse flex flex-col gap-3">
                  <div className="h-5 w-1/3 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-4 w-2/3 rounded bg-slate-100 dark:bg-slate-800/70" />
                </div>
              ))
            ) : previewJobs.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                New roles are being curated by the placement desk. Check back soon.
              </div>
            ) : (
              previewJobs.map((job) => (
                <article
                  key={job.id}
                  className="flex flex-col md:flex-row md:items-center justify-between gap-6 p-6 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      <span>{job.display_company}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{job.work_mode}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{job.location}</span>
                    </p>
                    <h3 className="mt-1.5 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {job.title}
                    </h3>
                    <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 line-clamp-2 max-w-2xl">
                      {job.description}
                    </p>
                    <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                      {job.required_skills.join(' · ')}
                    </p>
                  </div>

                  <div className="flex flex-row md:flex-col items-center md:items-end justify-between gap-3 shrink-0">
                    <div className="md:text-right">
                      <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {job.stipend}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {job.duration}
                      </p>
                    </div>
                    <Link
                      to="/signup"
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-900 hover:text-white dark:hover:bg-slate-100 dark:hover:text-slate-900 transition-colors whitespace-nowrap"
                    >
                      I’m Interested
                    </Link>
                  </div>
                </article>
              ))
            )}
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="scroll-mt-24 mx-auto max-w-6xl px-6 py-16">
          <div className="max-w-xl">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Simple access plans
            </h2>
            <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-400">
              Pay once via UPI QR, submit your transaction UTR, and our desk activates your account
              after verification.
            </p>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-2 max-w-4xl">
            {[
              {
                name: 'Monthly',
                audience: 'For active sprint applications',
                price: monthlyAmount,
                cadence: '30 days access',
                features: [
                  'Unlock "I’m Interested" on every open blind role',
                  'Private 2 MB PDF resume storage & profile dossier',
                  'Live application status tracking',
                  'Manual UPI verification within 1 business day',
                ],
                featured: false,
              },
              {
                name: 'Annual',
                audience: 'For full-year placement coverage',
                price: annualAmount,
                cadence: '365 days access',
                features: [
                  'Everything in Monthly across 365 full days',
                  'Effective cost of ₹42 per month (save 17%)',
                  'Priority screening review on newly posted roles',
                  'Automatic renewal extension from current expiry',
                ],
                featured: true,
              },
            ].map((plan) => (
              <div
                key={plan.name}
                className={`flex flex-col justify-between rounded-xl border p-7 bg-white dark:bg-slate-900 ${
                  plan.featured
                    ? 'border-[#1D4ED8] dark:border-blue-500'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {plan.audience}
                  </p>
                  <h3 className="mt-1 font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                    {plan.name}
                  </h3>
                  <div className="mt-4 flex items-baseline gap-2">
                    <span className="font-mono text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatINR(plan.price)}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {plan.cadence}
                    </span>
                  </div>

                  <ul className="mt-6 space-y-3 border-t border-slate-100 dark:border-slate-800 pt-6">
                    {plan.features.map((feat) => (
                      <li
                        key={feat}
                        className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-300"
                      >
                        <Check className="h-4 w-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  to="/signup"
                  className={`mt-8 inline-flex items-center justify-center rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${
                    plan.featured
                      ? 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  Choose {plan.name}
                </Link>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="mx-auto flex flex-col sm:flex-row max-w-6xl items-center justify-between gap-4 px-6 py-8 text-xs text-slate-500 dark:text-slate-400">
          <p className="font-display font-semibold text-slate-800 dark:text-slate-200">
            VettedDesk
          </p>
          <div className="flex items-center gap-6">
            <a href="#roles" className="hover:text-slate-900 dark:hover:text-slate-100">
              Open Roles
            </a>
            <a href="#pricing" className="hover:text-slate-900 dark:hover:text-slate-100">
              Pricing
            </a>
            <Link to="/login" className="hover:text-slate-900 dark:hover:text-slate-100">
              Sign in
            </Link>
            <Link to="/signup" className="hover:text-slate-900 dark:hover:text-slate-100">
              Create account
            </Link>
          </div>
          <p>© {new Date().getFullYear()} VettedDesk Placements</p>
        </div>
      </footer>
    </div>
  );
}
