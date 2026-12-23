import { useEffect, useState } from 'react';
import { FileText, Search, ExternalLink } from 'lucide-react';
import { WorkspaceShell } from '../components/Layout';
import { EmptyState, FilePreviewModal, SkeletonRows, StatusLabel } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { apiFetch, openSignedFile } from '../lib/api';
import { formatDate, isSafeHttpUrl, type Profile } from '../lib/types';

export function AdminCandidatesPage() {
  const { toast } = useToast();

  const [candidates, setCandidates] = useState<Profile[]>([]);
  const [skills, setSkills] = useState<string[]>([]);
  const [gradYears, setGradYears] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);

  const [q, setQ] = useState('');
  const [skill, setSkill] = useState('');
  const [gradYear, setGradYear] = useState('');
  const [minCgpa, setMinCgpa] = useState('');
  const [subscription, setSubscription] = useState('all');

  const [preview, setPreview] = useState<{ title: string; url: string } | null>(null);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (skill) params.set('skill', skill);
    if (gradYear) params.set('grad_year', gradYear);
    if (minCgpa) params.set('min_cgpa', minCgpa);
    if (subscription !== 'all') params.set('subscription', subscription);

    setLoading(true);
    apiFetch<{ candidates: Profile[]; skills: string[]; gradYears: number[] }>(
      `/api/admin/candidates?${params.toString()}`
    )
      .then((res) => {
        if (!active) return;
        setCandidates(res.candidates);
        setSkills(res.skills);
        setGradYears(res.gradYears);
      })
      .catch((err) => {
        if (active) toast.error(err instanceof Error ? err.message : 'Unable to load candidates.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [q, skill, gradYear, minCgpa, subscription, toast]);

  const handlePreview = async (userId: string, name: string) => {
    try {
      const url = await openSignedFile(`/api/resumes/signed/${encodeURIComponent(userId)}`);
      setPreview({ title: `${name} — Resume`, url });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to load resume.');
    }
  };

  return (
    <WorkspaceShell breadcrumb="Admin Console / Candidates">
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Candidate directory
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Filter registered students by skill, graduation year, CGPA, and membership status.
          </p>
        </div>

        {/* Filters */}
        <div className="grid gap-3 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, college, skill…"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>
          <select
            value={skill}
            onChange={(e) => setSkill(e.target.value)}
            aria-label="Filter by skill"
            className="md:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
          >
            <option value="">All skills</option>
            {skills.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={gradYear}
            onChange={(e) => setGradYear(e.target.value)}
            aria-label="Filter by graduation year"
            className="md:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
          >
            <option value="">All years</option>
            {gradYears.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
          <input
            type="number"
            step="0.1"
            min="0"
            max="10"
            value={minCgpa}
            onChange={(e) => setMinCgpa(e.target.value)}
            placeholder="Min CGPA"
            className="md:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono tabular-nums focus:border-blue-600 focus:outline-none"
          />
          <select
            value={subscription}
            onChange={(e) => setSubscription(e.target.value)}
            aria-label="Filter by subscription status"
            className="md:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
          >
            <option value="all">All statuses</option>
            <option value="active">Subscribed</option>
            <option value="inactive">Free / expired</option>
          </select>
        </div>

        {loading ? (
          <SkeletonRows count={4} />
        ) : candidates.length === 0 ? (
          <EmptyState
            title="No candidates match these filters"
            description="Clear one or more filters to browse the full student directory."
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Candidate</th>
                  <th className="px-5 py-3 font-medium">Academic</th>
                  <th className="px-5 py-3 font-medium text-right">CGPA</th>
                  <th className="px-5 py-3 font-medium">Skills</th>
                  <th className="px-5 py-3 font-medium">Membership</th>
                  <th className="px-5 py-3 font-medium text-right">Resume</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {candidates.map((c) => (
                  <tr
                    key={c.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="px-5 py-4">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {c.full_name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{c.email}</p>
                      <div className="mt-1 flex items-center gap-3 text-xs">
                        {isSafeHttpUrl(c.github_url) && (
                          <a
                            href={c.github_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-slate-600 dark:text-slate-400 hover:text-blue-700"
                          >
                            GitHub <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        {isSafeHttpUrl(c.linkedin_url) && (
                          <a
                            href={c.linkedin_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-slate-600 dark:text-slate-400 hover:text-blue-700"
                          >
                            LinkedIn <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-700 dark:text-slate-300">
                      <p className="font-medium">{c.college || '—'}</p>
                      <p className="text-slate-500 dark:text-slate-400">
                        {c.degree || 'Degree unlisted'}
                        {c.grad_year ? ` · ${c.grad_year}` : ''}
                      </p>
                    </td>
                    <td className="px-5 py-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {c.cgpa !== null && c.cgpa !== undefined ? c.cgpa.toFixed(2) : '—'}
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-600 dark:text-slate-400 max-w-[220px]">
                      {c.skills.length > 0 ? c.skills.join(' · ') : '—'}
                    </td>
                    <td className="px-5 py-4">
                      <StatusLabel
                        status={c.subscription_active ? 'active' : 'expired'}
                        kind="subscription"
                      />
                      {c.subscription_active && c.subscription_expires_at && (
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          Until {formatDate(c.subscription_expires_at)}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right">
                      {c.resume_path ? (
                        <button
                          type="button"
                          onClick={() => handlePreview(c.id, c.full_name)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          View PDF
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Missing</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
