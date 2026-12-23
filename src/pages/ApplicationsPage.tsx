import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { WorkspaceShell } from '../components/Layout';
import { EmptyState, SkeletonRows, StatusLabel } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { apiFetch } from '../lib/api';
import { formatDate, type ApplicationItem, type ApplicationStatus } from '../lib/types';

const PIPELINE_STEPS: ApplicationStatus[] = [
  'interested',
  'shortlisted',
  'forwarded',
  'interviewing',
  'hired',
];

const STEP_LABELS: Record<ApplicationStatus, string> = {
  interested: 'Interested',
  shortlisted: 'Shortlisted',
  forwarded: 'Forwarded',
  interviewing: 'Interviewing',
  hired: 'Hired',
  rejected: 'Rejected',
};

export function ApplicationsPage() {
  const { toast } = useToast();
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch<{ applications: ApplicationItem[] }>('/api/applications')
      .then((res) => {
        if (active) setApplications(res.applications);
      })
      .catch((err) => {
        if (active) toast.error(err instanceof Error ? err.message : 'Unable to load applications.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [toast]);

  return (
    <WorkspaceShell breadcrumb="Candidate Portal / Applications">
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Application tracker
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Live progress from your initial interest through agency shortlisting and HR interviews.
          </p>
        </div>

        {loading ? (
          <SkeletonRows count={3} />
        ) : applications.length === 0 ? (
          <EmptyState
            title="No applications submitted yet"
            description="Browse open blind roles and click “I’m Interested” to enter the screening pipeline."
            action={
              <Link
                to="/feed"
                className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF]"
              >
                Explore open roles
              </Link>
            }
          />
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            {applications.map((item) => {
              const currentIdx = PIPELINE_STEPS.indexOf(item.status);
              const isRejected = item.status === 'rejected';

              return (
                <article key={item.id} className="p-6 flex flex-col gap-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        <span>{item.job?.display_company || 'Curated Role'}</span>
                        <span aria-hidden="true"> · </span>
                        <span>Applied {formatDate(item.created_at)}</span>
                        {item.job?.stipend && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono tabular-nums">{item.job.stipend}</span>
                          </>
                        )}
                      </p>
                      <h2 className="mt-1 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                        {item.job?.title || 'Role unavailable'}
                      </h2>
                    </div>
                    <StatusLabel status={item.status} />
                  </div>

                  {/* Clean horizontal progression track */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-xs">
                    {isRejected ? (
                      <span className="font-medium text-red-700 dark:text-red-400">
                        Not selected for this cohort
                      </span>
                    ) : (
                      PIPELINE_STEPS.map((step, idx) => {
                        const reached = idx <= currentIdx;
                        const current = idx === currentIdx;
                        return (
                          <div key={step} className="inline-flex items-center gap-2">
                            <span
                              className={
                                current
                                  ? 'font-semibold text-blue-700 dark:text-blue-400 underline underline-offset-4'
                                  : reached
                                  ? 'font-medium text-slate-900 dark:text-slate-100'
                                  : 'text-slate-400 dark:text-slate-500'
                              }
                            >
                              {STEP_LABELS[step]}
                            </span>
                            {idx < PIPELINE_STEPS.length - 1 && (
                              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                                →
                              </span>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {item.screening_answer && (
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Your screening note
                      </p>
                      <p className="mt-1 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                        {item.screening_answer}
                      </p>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </WorkspaceShell>
  );
}
