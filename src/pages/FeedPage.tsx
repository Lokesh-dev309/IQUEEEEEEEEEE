import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, CheckCircle2, Lock } from 'lucide-react';
import { WorkspaceShell } from '../components/Layout';
import { EmptyState, Modal, SkeletonRows } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiFetch, ApiError } from '../lib/api';
import { isProfileSubscribed, type ApplicationItem, type PublicJob, type WorkMode } from '../lib/types';

export function FeedPage() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [jobs, setJobs] = useState<PublicJob[]>([]);
  const [skills, setSkills] = useState<string[]>([]);
  const [appliedIds, setAppliedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [workMode, setWorkMode] = useState<'All' | WorkMode>('All');
  const [selectedSkill, setSelectedSkill] = useState('');

  const [activeJob, setActiveJob] = useState<PublicJob | null>(null);
  const [gateModal, setGateModal] = useState<'subscribe' | 'resume' | null>(null);
  const [answer, setAnswer] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const subscribed = isProfileSubscribed(user);
  const hasResume = Boolean(user?.resume_path);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      apiFetch<{ jobs: PublicJob[]; skills: string[] }>('/api/public/jobs'),
      apiFetch<{ applications: ApplicationItem[] }>('/api/applications'),
    ])
      .then(([jobsRes, appsRes]) => {
        if (!active) return;
        setJobs(jobsRes.jobs);
        setSkills(jobsRes.skills);
        setAppliedIds(new Set(appsRes.applications.map((a) => a.job_id)));
      })
      .catch((err) => {
        if (active) toast.error(err instanceof Error ? err.message : 'Unable to load internships.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [toast]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs.filter((job) => {
      if (workMode !== 'All' && job.work_mode !== workMode) return false;
      if (selectedSkill && !job.required_skills.includes(selectedSkill)) return false;
      if (q) {
        const hay = `${job.title} ${job.display_company} ${job.location} ${job.required_skills.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [jobs, search, workMode, selectedSkill]);

  const handleInterestClick = (job: PublicJob) => {
    if (!subscribed) {
      setGateModal('subscribe');
      return;
    }
    if (!hasResume) {
      setGateModal('resume');
      return;
    }
    setActiveJob(job);
    setAnswer('');
  };

  const handleSubmitInterest = async () => {
    if (!activeJob) return;
    setSubmitting(true);
    try {
      await apiFetch('/api/applications', {
        method: 'POST',
        body: JSON.stringify({
          job_id: activeJob.id,
          screening_answer: answer.trim(),
        }),
      });
      setAppliedIds((prev) => new Set(prev).add(activeJob.id));
      toast.success(`Interest submitted for ${activeJob.title}.`);
      setActiveJob(null);
      setAnswer('');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'SUBSCRIPTION_REQUIRED') {
        setActiveJob(null);
        setGateModal('subscribe');
      } else if (err instanceof ApiError && err.code === 'RESUME_REQUIRED') {
        setActiveJob(null);
        setGateModal('resume');
      } else {
        toast.error(err instanceof Error ? err.message : 'Unable to submit application.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <WorkspaceShell
      breadcrumb="Candidate Portal / Internship Feed"
      actions={
        !subscribed ? (
          <Link
            to="/subscribe"
            className="rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0"
          >
            Activate subscription
          </Link>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Curated blind listings
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Company names and HR contacts remain protected until our desk shortlists your profile.
          </p>
        </div>

        {/* Account readiness prompt */}
        {(!subscribed || !hasResume) && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4">
            <div className="text-sm text-slate-700 dark:text-slate-300">
              {!subscribed ? (
                <span>
                  Your account is currently on free browsing. Activate a plan to unlock the “I’m
                  Interested” application flow.
                </span>
              ) : (
                <span>
                  Upload your PDF resume (max 2 MB) on your profile before expressing interest in
                  roles.
                </span>
              )}
            </div>
            <Link
              to={!subscribed ? '/subscribe' : '/profile'}
              className="text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              {!subscribed ? 'View plans' : 'Upload resume'}
            </Link>
          </div>
        )}

        {/* Filter Toolbar */}
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search roles, cities, or skills…"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-4 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start">
            {(['All', 'Remote', 'Hybrid', 'Onsite'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setWorkMode(mode)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  workMode === mode
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <select
            value={selectedSkill}
            onChange={(e) => setSelectedSkill(e.target.value)}
            aria-label="Filter by skill"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-800 dark:text-slate-200 focus:border-blue-600 focus:outline-none"
          >
            <option value="">All skills</option>
            {skills.map((skill) => (
              <option key={skill} value={skill}>
                {skill}
              </option>
            ))}
          </select>
        </div>

        {/* Listings */}
        {loading ? (
          <SkeletonRows count={4} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No matching internships found"
            description="Adjust your search query, work mode, or skill filter to view open curated roles."
            action={
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setWorkMode('All');
                  setSelectedSkill('');
                }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Reset filters
              </button>
            }
          />
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            {filtered.map((job) => {
              const applied = appliedIds.has(job.id);
              return (
                <article
                  key={job.id}
                  className="p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-6 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      <span>{job.display_company}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{job.work_mode}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{job.location}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{job.duration}</span>
                    </p>
                    <h2 className="mt-1.5 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {job.title}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400 max-w-2xl">
                      {job.description}
                    </p>
                    <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                      {job.required_skills.join(' · ')}
                    </p>
                  </div>

                  <div className="flex flex-row lg:flex-col items-center lg:items-end justify-between gap-3 shrink-0 lg:min-w-[160px]">
                    <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {job.stipend}
                    </p>
                    {applied ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        <CheckCircle2 className="h-4 w-4" />
                        Interest submitted
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleInterestClick(job)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0"
                      >
                        {!subscribed && <Lock className="h-3.5 w-3.5" />}
                        I’m Interested
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Subscription Gate Modal */}
      <Modal
        open={gateModal === 'subscribe'}
        onClose={() => setGateModal(null)}
        title="Subscription required"
        description="Activate a Monthly or Annual pass to express interest in curated roles."
      >
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Your free account can browse every blind listing. Submitting your profile directly to our
          placement desk shortlist requires an active subscription verified via UPI.
        </p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => setGateModal(null)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Not now
          </button>
          <Link
            to="/subscribe"
            className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF]"
          >
            Go to subscription plans
          </Link>
        </div>
      </Modal>

      {/* Resume Gate Modal */}
      <Modal
        open={gateModal === 'resume'}
        onClose={() => setGateModal(null)}
        title="Upload your resume first"
        description="Admins require a PDF resume (max 2 MB) to shortlist you for hiring managers."
      >
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Head over to your profile to upload your latest PDF resume and verify your skills, CGPA,
          and project links before submitting interest.
        </p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => setGateModal(null)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <Link
            to="/profile"
            className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF]"
          >
            Complete profile
          </Link>
        </div>
      </Modal>

      {/* Screening Question Modal */}
      <Modal
        open={Boolean(activeJob)}
        onClose={() => setActiveJob(null)}
        title={activeJob ? `Confirm interest: ${activeJob.title}` : ''}
        description={activeJob ? `${activeJob.display_company} · ${activeJob.stipend}` : ''}
      >
        {activeJob && (
          <div className="space-y-4">
            <div>
              <label
                htmlFor="screening-answer"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-2"
              >
                {activeJob.screening_question || 'Briefly explain why you are a strong fit for this role:'}
              </label>
              <textarea
                id="screening-answer"
                rows={4}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="Write 2–4 concrete sentences about relevant work or projects…"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              Your latest uploaded PDF resume and profile details will be attached for admin review.
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setActiveJob(null)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmitInterest}
                className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
              >
                {submitting ? 'Submitting…' : 'Submit interest'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </WorkspaceShell>
  );
}
