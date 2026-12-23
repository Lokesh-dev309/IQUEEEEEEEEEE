import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download, FileText } from 'lucide-react';
import { WorkspaceShell } from '../components/Layout';
import { EmptyState, FilePreviewModal, SkeletonRows, StatusLabel } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { apiFetch, downloadAuthenticatedCsv, openSignedFile } from '../lib/api';
import {
  formatDate,
  formatINR,
  type AdminJob,
  type ApplicationItem,
  type ApplicationStatus,
} from '../lib/types';

const STATUS_OPTIONS: ApplicationStatus[] = [
  'interested',
  'shortlisted',
  'forwarded',
  'interviewing',
  'hired',
  'rejected',
];

export function AdminJobPipelinePage() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();

  const [job, setJob] = useState<AdminJob | null>(null);
  const [applicants, setApplicants] = useState<ApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<{ title: string; url: string } | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    apiFetch<{ job: AdminJob; applicants: ApplicationItem[] }>(
      `/api/admin/jobs/${encodeURIComponent(id)}`
    )
      .then((res) => {
        if (active) {
          setJob(res.job);
          setApplicants(res.applicants);
        }
      })
      .catch((err) => {
        if (active) toast.error(err instanceof Error ? err.message : 'Unable to load pipeline.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, toast]);

  const handleStatusChange = async (appId: string, status: ApplicationStatus) => {
    try {
      await apiFetch(`/api/admin/applications/${encodeURIComponent(appId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setApplicants((prev) => prev.map((a) => (a.id === appId ? { ...a, status } : a)));
      toast.success(`Candidate marked ${status}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update status.');
    }
  };

  const handleViewResume = async (userId: string, name: string) => {
    try {
      const url = await openSignedFile(`/api/resumes/signed/${encodeURIComponent(userId)}`);
      setPreview({ title: `${name} — Resume`, url });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to load resume.');
    }
  };

  const handleExportCsv = async () => {
    if (!job) return;
    setExporting(true);
    try {
      const slug = job.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      await downloadAuthenticatedCsv(
        `/api/admin/jobs/${encodeURIComponent(job.id)}/export?scope=shortlist`,
        `${slug}-shortlist.csv`
      );
      toast.success('Shortlist CSV downloaded.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <WorkspaceShell
      breadcrumb={`Admin Console / Jobs / ${job?.title || 'Pipeline'}`}
      actions={
        job ? (
          <button
            type="button"
            disabled={exporting || applicants.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            {exporting ? 'Exporting…' : 'Export shortlist CSV'}
          </button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-6">
        <Link
          to="/admin/jobs"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 self-start"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to jobs
        </Link>

        {loading || !job ? (
          <SkeletonRows count={3} />
        ) : (
          <>
            {/* Private Role Brief */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Public label: {job.display_company} · {job.work_mode} · {job.location}
                </p>
                <h1 className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
                  {job.title}
                </h1>
                <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">
                  Private employer: <span className="font-semibold">{job.real_company_name}</span> ·{' '}
                  HR: <span>{job.hr_contact}</span>
                </p>
              </div>
              <div className="flex items-center gap-8 border-t lg:border-t-0 pt-4 lg:pt-0 border-slate-200 dark:border-slate-800 shrink-0">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Commission fee</p>
                  <p className="mt-0.5 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatINR(job.commission_fee)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Status</p>
                  <div className="mt-1">
                    <StatusLabel status={job.commission_status} kind="commission" />
                  </div>
                </div>
              </div>
            </section>

            {/* Applicants */}
            {applicants.length === 0 ? (
              <EmptyState
                title="No applicants yet"
                description="Once subscribed students click “I’m Interested” on this role, they will appear here with skill match and screening answers."
              />
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                {applicants.map((item) => {
                  const candidate = item.candidate;
                  return (
                    <article key={item.id} className="p-6 flex flex-col gap-4">
                      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                              {candidate?.full_name || 'Unknown Candidate'}
                            </h2>
                            <span className="font-mono text-xs font-medium tabular-nums text-blue-700 dark:text-blue-400">
                              {item.skill_match ?? 0}% skill match
                            </span>
                            {candidate?.cgpa !== null && candidate?.cgpa !== undefined && (
                              <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                                CGPA {candidate.cgpa.toFixed(2)}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            {candidate?.college || 'College unlisted'}
                            {candidate?.grad_year ? ` · Class of ${candidate.grad_year}` : ''} ·{' '}
                            {candidate?.email} · Applied {formatDate(item.created_at)}
                          </p>
                          {candidate?.skills && candidate.skills.length > 0 && (
                            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                              {candidate.skills.join(' · ')}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3 shrink-0">
                          {candidate?.resume_path && (
                            <button
                              type="button"
                              onClick={() =>
                                handleViewResume(candidate.id, candidate.full_name)
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              View resume
                            </button>
                          )}

                          <select
                            aria-label={`Application status for ${candidate?.full_name || 'candidate'}`}
                            value={item.status}
                            onChange={(e) =>
                              handleStatusChange(item.id, e.target.value as ApplicationStatus)
                            }
                            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none capitalize"
                          >
                            {STATUS_OPTIONS.map((status) => (
                              <option key={status} value={status} className="capitalize">
                                {status}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {item.screening_answer && (
                        <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Screening answer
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
          </>
        )}
      </div>

      <FilePreviewModal
        open={Boolean(preview)}
        onClose={() => setPreview(null)}
        title={preview?.title || 'Resume preview'}
        url={preview?.url || null}
        kind="pdf"
      />
    </WorkspaceShell>
  );
}
