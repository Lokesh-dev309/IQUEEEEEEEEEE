import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Copy, Check, Upload } from 'lucide-react';
import { WorkspaceShell } from '../components/Layout';
import { StatusLabel } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiFetch } from '../lib/api';
import {
  formatDate,
  formatINR,
  isProfileSubscribed,
  type PlanName,
  type SubscriptionItem,
} from '../lib/types';

export function SubscribePage() {
  const { user, config, refreshUser } = useAuth();
  const { toast } = useToast();

  const [selectedPlan, setSelectedPlan] = useState<PlanName>('Annual');
  const [utr, setUtr] = useState('');
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<SubscriptionItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const upiId = config?.upiId || 'vetteddesk.placements@upi';
  const payeeName = config?.payeeName || 'VettedDesk Placements';
  const monthlyAmount = config?.plans.Monthly.amount ?? 50;
  const annualAmount = config?.plans.Annual.amount ?? 500;
  const active = isProfileSubscribed(user);

  const loadHistory = async () => {
    try {
      const res = await apiFetch<{ subscriptions: SubscriptionItem[] }>('/api/subscriptions');
      setHistory(res.subscriptions);
    } catch {
      // Quiet fallback
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    void refreshUser();
    void loadHistory();
  }, [refreshUser]);

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(upiId);
      setCopied(true);
      toast.success('UPI ID copied.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Copy failed. Select the UPI ID manually.');
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (file && file.size > 2 * 1024 * 1024) {
      toast.error('Screenshot must be 2 MB or smaller.');
      return;
    }
    setScreenshotFile(file);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (utr.trim().length < 6) {
      toast.error('Enter a valid UTR / Transaction ID (at least 6 characters).');
      return;
    }

    const formData = new FormData();
    formData.append('plan_name', selectedPlan);
    formData.append('utr_reference', utr.trim());
    if (screenshotFile) {
      formData.append('screenshot', screenshotFile);
    }

    setSubmitting(true);
    try {
      await apiFetch('/api/subscriptions', {
        method: 'POST',
        body: formData,
      });
      toast.success('Payment reference submitted for admin verification.');
      setUtr('');
      setScreenshotFile(null);
      await loadHistory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to submit payment request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <WorkspaceShell breadcrumb="Candidate Portal / Subscription">
      <div className="flex flex-col gap-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Subscription & UPI verification
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Complete a manual UPI transfer and submit the UTR reference. Access activates once an
              admin approves it.
            </p>
          </div>
          <div className="text-left sm:text-right shrink-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">Current status</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {active
                ? `Active until ${formatDate(user?.subscription_expires_at)}`
                : 'No active plan'}
            </p>
          </div>
        </div>

        <div className="grid gap-8 lg:grid-cols-12 items-start">
          {/* Plan selector + UPI QR */}
          <div className="lg:col-span-6 space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              {(
                [
                  { name: 'Monthly' as PlanName, amount: monthlyAmount, days: '30 days' },
                  { name: 'Annual' as PlanName, amount: annualAmount, days: '365 days · Save 17%' },
                ] as const
              ).map((plan) => {
                const isSelected = selectedPlan === plan.name;
                return (
                  <button
                    key={plan.name}
                    type="button"
                    onClick={() => setSelectedPlan(plan.name)}
                    className={`text-left rounded-xl border p-5 transition-colors bg-white dark:bg-slate-900 ${
                      isSelected
                        ? 'border-[#1D4ED8] dark:border-blue-500'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <p className="text-xs text-slate-500 dark:text-slate-400">{plan.days}</p>
                    <p className="mt-1 font-display text-base font-bold text-slate-900 dark:text-slate-100">
                      {plan.name}
                    </p>
                    <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatINR(plan.amount)}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row items-center gap-6">
              <div className="shrink-0 rounded-lg border border-slate-200 bg-white p-2">
                <img
                  src={`/api/upi-qr?plan=${encodeURIComponent(selectedPlan)}`}
                  alt={`UPI QR code for ${selectedPlan} plan`}
                  className="h-40 w-40 object-contain"
                />
              </div>

              <div className="min-w-0 flex-1 text-center sm:text-left">
                <p className="text-xs text-slate-500 dark:text-slate-400">Scan with any UPI app</p>
                <p className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  {payeeName}
                </p>
                <p className="mt-2 font-mono text-sm font-medium text-slate-800 dark:text-slate-200 break-all">
                  {upiId}
                </p>
                <button
                  type="button"
                  onClick={handleCopyUpi}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy UPI ID'}
                </button>
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  Amount: {formatINR(selectedPlan === 'Annual' ? annualAmount : monthlyAmount)}
                </p>
              </div>
            </div>
          </div>

          {/* UTR submission form */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
          >
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Submit payment reference
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Selected: <span className="font-medium text-slate-900 dark:text-slate-100">{selectedPlan}</span> (
                <span className="font-mono tabular-nums">
                  {formatINR(selectedPlan === 'Annual' ? annualAmount : monthlyAmount)}
                </span>
                )
              </p>
            </div>

            <div>
              <label
                htmlFor="utr-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                UPI UTR / Transaction ID
              </label>
              <input
                id="utr-input"
                type="text"
                required
                minLength={6}
                value={utr}
                onChange={(e) => setUtr(e.target.value)}
                placeholder="e.g. 435689104221"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Payment screenshot (optional, PNG/JPG/WEBP, max 2 MB)
              </label>
              <label className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-4 py-4 text-sm text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors">
                <Upload className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {screenshotFile ? screenshotFile.name : 'Choose screenshot image'}
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60 transition-colors"
            >
              {submitting ? 'Submitting…' : 'Submit for verification'}
            </button>
          </form>
        </div>

        {/* History Table */}
        <section>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Payment history
          </h2>
          {loadingHistory ? (
            <div className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
          ) : history.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No payment requests submitted yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3 font-medium">Plan</th>
                    <th className="px-5 py-3 font-medium">UTR Reference</th>
                    <th className="px-5 py-3 font-medium text-right">Amount</th>
                    <th className="px-5 py-3 font-medium">Submitted</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {history.map((item) => (
                    <tr key={item.id}>
                      <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-slate-100">
                        {item.plan_name}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-700 dark:text-slate-300">
                        {item.utr_reference}
                      </td>
                      <td className="px-5 py-3.5 font-mono tabular-nums text-right text-slate-900 dark:text-slate-100">
                        {formatINR(item.amount)}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatDate(item.created_at)}
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusLabel status={item.status} kind="subscription" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </WorkspaceShell>
  );
}
