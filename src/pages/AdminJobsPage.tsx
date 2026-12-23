import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Pencil, Trash2, Users } from 'lucide-react';
import { WorkspaceShell } from '../components/Layout';
import { EmptyState, Modal, SkeletonRows, SkillsInput, StatusLabel } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { apiFetch } from '../lib/api';
import {
  formatINR,
  type AdminJob,
  type CommissionStatus,
  type JobStatus,
  type WorkMode,
} from '../lib/types';

interface JobFormState {
  title: string;
  display_company: string;
  real_company_name: string;
  hr_contact: string;
  commission_fee: string;
  commission_status: CommissionStatus;
  location: string;
  work_mode: WorkMode;
  stipend: string;
  duration: string;
  description: string;
  required_skills: string[];
  screening_question: string;
  status: JobStatus;
}

const emptyForm: JobFormState = {
  title: '',
  display_company: '',
  real_company_name: '',
  hr_contact: '',
  commission_fee: '15000',
  commission_status: 'pending',
  location: 'Bengaluru',
  work_mode: 'Hybrid',
  stipend: '₹30,000 / mo',
  duration: '6 Months',
  description: '',
  required_skills: [],
  screening_question: '',
  status: 'open',
};

export function AdminJobsPage() {
  const { toast } = useToast();
  const [jobs, setJobs] = useState<AdminJob[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<JobFormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminJob | null>(null);

  const loadJobs = async () => {
    try {
      const res = await apiFetch<{ jobs: AdminJob[] }>('/api/admin/jobs');
      setJobs(res.jobs);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to load jobs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadJobs();
  }, []);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setModalOpen(true);
  };

  const openEdit = (job: AdminJob) => {
    setEditingId(job.id);
    setForm({
      title: job.title,
      display_company: job.display_company,
      real_company_name: job.real_company_name,
      hr_contact: job.hr_contact,
      commission_fee: String(job.commission_fee),
      commission_status: job.commission_status,
      location: job.location,
      work_mode: job.work_mode,
      stipend: job.stipend,
      duration: job.duration,
      description: job.description,
      required_skills: job.required_skills,
      screening_question: job.screening_question || '',
      status: job.status,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const payload = {
      ...form,
      commission_fee: Number(form.commission_fee) || 0,
    };
    try {
      if (editingId) {
        await apiFetch(`/api/admin/jobs/${encodeURIComponent(editingId)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        toast.success('Role updated.');
      } else {
        await apiFetch('/api/admin/jobs', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast.success('Blind role published.');
      }
      setModalOpen(false);
      await loadJobs();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save job.');
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (job: AdminJob) => {
    const nextStatus: JobStatus = job.status === 'open' ? 'closed' : 'open';
    try {
      await apiFetch(`/api/admin/jobs/${encodeURIComponent(job.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus }),
      });
      setJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, status: nextStatus } : j)));
      toast.success(`Role marked ${nextStatus}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/admin/jobs/${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
      });
      setJobs((prev) => prev.filter((j) => j.id !== deleteTarget.id));
      toast.success('Role removed.');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <WorkspaceShell
      breadcrumb="Admin Console / Jobs & Pipeline"
      actions={
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          New blind role
        </button>
      }
    >
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Jobs & commissions
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Real company names, HR contacts, and placement fees stay strictly inside the admin
            console.
          </p>
        </div>

        {loading ? (
          <SkeletonRows count={4} />
        ) : jobs.length === 0 ? (
          <EmptyState
            title="No internships posted yet"
            description="Create your first blind listing with private employer details and commission fee."
            action={
              <button
                type="button"
                onClick={openCreate}
                className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF]"
              >
                Post first role
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Role & Blind Label</th>
                  <th className="px-5 py-3 font-medium">Real Employer (Private)</th>
                  <th className="px-5 py-3 font-medium text-right">Commission</th>
                  <th className="px-5 py-3 font-medium text-right">Applicants</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {jobs.map((job) => (
                  <tr
                    key={job.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="px-5 py-4">
                      <Link
                        to={`/admin/jobs/${job.id}`}
                        className="font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-blue-400"
                      >
                        {job.title}
                      </Link>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {job.display_company} · {job.work_mode} · {job.stipend}
                      </p>
                    </td>
                    <td className="px-5 py-4">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {job.real_company_name}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                        {job.hr_contact}
                      </p>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <p className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatINR(job.commission_fee)}
                      </p>
                      <div className="mt-0.5 flex justify-end">
                        <StatusLabel status={job.commission_status} kind="commission" />
                      </div>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Link
                        to={`/admin/jobs/${job.id}`}
                        className="inline-flex items-center gap-1 font-mono text-sm font-medium tabular-nums text-blue-700 dark:text-blue-400 hover:underline"
                      >
                        <Users className="h-3.5 w-3.5" />
                        {job.applicant_count ?? 0}
                      </Link>
                    </td>
                    <td className="px-5 py-4">
                      <button
                        type="button"
                        onClick={() => toggleStatus(job)}
                        title="Toggle open/closed"
                        className="hover:underline"
                      >
                        <StatusLabel status={job.status} kind="job" />
                      </button>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center justify-end gap-2">
                        <Link
                          to={`/admin/jobs/${job.id}`}
                          className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 whitespace-nowrap"
                        >
                          Pipeline
                        </Link>
                        <button
                          type="button"
                          onClick={() => openEdit(job)}
                          aria-label={`Edit ${job.title}`}
                          className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(job)}
                          aria-label={`Delete ${job.title}`}
                          className="p-1.5 text-slate-500 hover:text-red-600 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit blind role' : 'Post new blind role'}
        description="Public listings show only the blind label; real employer and fee fields remain admin-only."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Role title
              </label>
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="React Native Intern"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Public blind company label
              </label>
              <input
                required
                value={form.display_company}
                onChange={(e) => setForm({ ...form, display_company: e.target.value })}
                placeholder="Funded Fintech Startup"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 border-y border-slate-100 dark:border-slate-800 py-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Real company name (admin only)
              </label>
              <input
                required
                value={form.real_company_name}
                onChange={(e) => setForm({ ...form, real_company_name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                HR contact (admin only)
              </label>
              <input
                required
                value={form.hr_contact}
                onChange={(e) => setForm({ ...form, hr_contact: e.target.value })}
                placeholder="Name <hr@company.com>"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Commission fee (INR, admin only)
              </label>
              <input
                type="number"
                min={0}
                required
                value={form.commission_fee}
                onChange={(e) => setForm({ ...form, commission_fee: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Commission status
              </label>
              <select
                value={form.commission_status}
                onChange={(e) =>
                  setForm({ ...form, commission_status: e.target.value as CommissionStatus })
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="pending">Pending</option>
                <option value="invoiced">Invoiced</option>
                <option value="paid">Paid</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Location
              </label>
              <input
                required
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Work mode
              </label>
              <select
                value={form.work_mode}
                onChange={(e) => setForm({ ...form, work_mode: e.target.value as WorkMode })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="Remote">Remote</option>
                <option value="Hybrid">Hybrid</option>
                <option value="Onsite">Onsite</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Stipend
              </label>
              <input
                required
                value={form.stipend}
                onChange={(e) => setForm({ ...form, stipend: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Duration
              </label>
              <input
                required
                value={form.duration}
                onChange={(e) => setForm({ ...form, duration: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Role description
            </label>
            <textarea
              required
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Required skills
            </label>
            <SkillsInput
              value={form.required_skills}
              onChange={(skills) => setForm({ ...form, required_skills: skills })}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Screening question (optional)
              </label>
              <input
                value={form.screening_question}
                onChange={(e) => setForm({ ...form, screening_question: e.target.value })}
                placeholder="One focused question shown on apply…"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Listing status
              </label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as JobStatus })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="open">Open</option>
                <option value="closed">Closed</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
            >
              {saving ? 'Saving…' : editingId ? 'Save changes' : 'Publish role'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete internship listing?"
        description={
          deleteTarget
            ? `This permanently removes "${deleteTarget.title}" and its associated application records.`
            : ''
        }
      >
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={() => setDeleteTarget(null)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={confirmDelete}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
          >
            Delete role
          </button>
        </div>
      </Modal>
    </WorkspaceShell>
  );
}
