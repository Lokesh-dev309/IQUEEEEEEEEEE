import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { WorkspaceShell } from '../components/Layout';
import { SkeletonRows, StatusLabel } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { apiFetch } from '../lib/api';
import { formatDate, formatINR, type ApplicationStatus, type SubscriptionItem } from '../lib/types';

interface OverviewResponse {
  kpis: {
    totalCandidates: number;
    activeSubscribers: number;
    pendingPayments: number;
    openJobs: number;
    totalCommissionPipeline: number;
    commissionPaid: number;
    totalApplications: number;
  };
  recentApplications: Array<{
    id: string;
    status: ApplicationStatus;
    created_at: string;
    candidate_name: string;
    candidate_college: string;
    job_title: string;
    job_id: string;
    real_company_name: string;
  }>;
  pendingQueue: SubscriptionItem[];
}

export function AdminOverviewPage() {
  const { toast } = useToast();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch<OverviewResponse>('/api/admin/overview')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) toast.error(err instanceof Error ? err.message : 'Unable to load dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [toast]);

  return (
    <WorkspaceShell
      breadcrumb="Admin Console / Overview"
      actions={
        <Link
          to="/admin/jobs"
          className="rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0"
        >
          Post internship
        </Link>
      }
    >
      <div className="flex flex-col gap-8">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Placement desk overview
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Snapshot of registered candidates, active memberships, payment approvals, and commission
            pipeline.
          </p>
        </div>

        {loading || !data ? (
          <SkeletonRows count={4} />
        ) : (
          <>
            {/* KPI Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-5 border-y border-slate-200 dark:border-slate-800 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-xl border">
              {[
                { label: 'Total candidates', value: String(data.kpis.totalCandidates) },
                { label: 'Active subscribers', value: String(data.kpis.activeSubscribers) },
                { label: 'Pending payments', value: String(data.kpis.pendingPayments) },
                { label: 'Open roles', value: String(data.kpis.openJobs) },
                {
                  label: 'Commission pipeline',
                  value: formatINR(data.kpis.totalCommissionPipeline),
                  sub: `${formatINR(data.kpis.commissionPaid)} paid`,
                },
              ].map((kpi) => (
                <div key={kpi.label} className="p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</p>
                  <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {kpi.value}
                  </p>
                  {kpi.sub && (
                    <p className="mt-1 text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {kpi.sub}
                    </p>
                  )}
                </div>
              ))}
            </div>

            <div className="grid gap-8 lg:grid-cols-12">
              {/* Recent Applications */}
              <section className="lg:col-span-7">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Recent applicant activity
                  </h2>
                  <Link
                    to="/admin/jobs"
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                  >
                    Manage jobs
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  {data.recentApplications.length === 0 ? (
                    <p className="p-6 text-sm text-slate-500 dark:text-slate-400">
                      No applications yet.
                    </p>
                  ) : (
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3 font-medium">Candidate</th>
                          <th className="px-4 py-3 font-medium">Role & Employer</th>
                          <th className="px-4 py-3 font-medium">Stage</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {data.recentApplications.map((app) => (
                          <tr
                            key={app.id}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                          >
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-900 dark:text-slate-100">
                                {app.candidate_name}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {app.candidate_college || formatDate(app.created_at)}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <Link
                                to={`/admin/jobs/${app.job_id}`}
                                className="font-medium text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-blue-400"
                              >
                                {app.job_title}
                              </Link>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {app.real_company_name}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <StatusLabel status={app.status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>

              {/* Pending UPI Queue */}
              <section className="lg:col-span-5">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Pending UPI approvals
                  </h2>
                  <Link
                    to="/admin/subscriptions"
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                  >
                    Open queue
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  {data.pendingQueue.length === 0 ? (
                    <p className="p-6 text-sm text-slate-500 dark:text-slate-400">
                      All payment requests have been reviewed.
                    </p>
                  ) : (
                    data.pendingQueue.map((item) => (
                      <div key={item.id} className="p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                            {item.candidate_name}
                          </p>
                          <p className="mt-0.5 text-xs font-mono text-slate-500 dark:text-slate-400">
                            {item.plan_name} · UTR {item.utr_reference}
                          </p>
                        </div>
                        <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                          {formatINR(item.amount)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </>
        )}
      </div>
    </WorkspaceShell>
  );
}
