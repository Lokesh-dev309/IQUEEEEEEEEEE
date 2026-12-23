import { useEffect, useState } from 'react';
import { Check, X, Image as ImageIcon } from 'lucide-react';
import { WorkspaceShell } from '../components/Layout';
import { EmptyState, FilePreviewModal, SkeletonRows, StatusLabel } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { apiFetch, openSignedFile } from '../lib/api';
import { formatDate, formatINR, type SubscriptionItem } from '../lib/types';

export function AdminSubscriptionsPage() {
  const { toast } = useToast();
  const [items, setItems] = useState<SubscriptionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ title: string; url: string } | null>(null);

  const load = async () => {
    try {
      const res = await apiFetch<{ subscriptions: SubscriptionItem[] }>('/api/admin/subscriptions');
      setItems(res.subscriptions);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to load payment queue.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleAction = async (id: string, action: 'approve' | 'reject') => {
    setBusyId(id);
    try {
      await apiFetch(`/api/admin/subscriptions/${encodeURIComponent(id)}/${action}`, {
        method: 'POST',
      });
      toast.success(
        action === 'approve'
          ? 'Payment approved and subscription extended.'
          : 'Payment request rejected.'
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleViewScreenshot = async (subId: string, name: string) => {
    try {
      const url = await openSignedFile(`/api/screenshots/signed/${encodeURIComponent(subId)}`);
      setPreview({ title: `${name} — Payment screenshot`, url });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to open screenshot.');
    }
  };

  const pendingCount = items.filter((i) => i.status === 'pending').length;

  return (
    <WorkspaceShell breadcrumb="Admin Console / UPI Payments">
      <div className="flex flex-col gap-6">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Subscription verification queue
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Approving a request atomically activates the plan and extends expiry by 30 or 365 days.
            </p>
          </div>
          <p className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
            {pendingCount} pending
          </p>
        </div>

        {loading ? (
          <SkeletonRows count={3} />
        ) : items.length === 0 ? (
          <EmptyState
            title="No payment requests yet"
            description="When students submit a UPI UTR reference on /subscribe, it will appear in this verification queue."
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Candidate</th>
                  <th className="px-5 py-3 font-medium">Plan</th>
                  <th className="px-5 py-3 font-medium">UTR Reference</th>
                  <th className="px-5 py-3 font-medium text-right">Amount</th>
                  <th className="px-5 py-3 font-medium">Submitted</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right">Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="px-5 py-4">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {item.candidate_name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {item.candidate_email}
                      </p>
                    </td>
                    <td className="px-5 py-4 text-slate-800 dark:text-slate-200">
                      {item.plan_name}
                      <span className="block text-xs text-slate-500 dark:text-slate-400">
                        +{item.duration_days} days
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <span className="font-mono text-xs text-slate-900 dark:text-slate-100">
                        {item.utr_reference}
                      </span>
                      {item.screenshot_path && (
                        <button
                          type="button"
                          onClick={() =>
                            handleViewScreenshot(item.id, item.candidate_name || 'Student')
                          }
                          className="mt-1 flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                        >
                          <ImageIcon className="h-3 w-3" />
                          View proof
                        </button>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatINR(item.amount)}
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatDate(item.created_at)}
                    </td>
                    <td className="px-5 py-4">
                      <StatusLabel status={item.status} kind="subscription" />
                    </td>
                    <td className="px-5 py-4">
                      {item.status === 'pending' ? (
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handleAction(item.id, 'approve')}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handleAction(item.id, 'reject')}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-red-50 hover:text-red-700 hover:border-red-200 dark:hover:bg-red-950/30 dark:hover:text-red-400 disabled:opacity-60 whitespace-nowrap"
                          >
                            <X className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        </div>
                      ) : (
                        <span className="block text-right text-xs text-slate-400">
                          Reviewed {formatDate(item.reviewed_at)}
                        </span>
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
        title={preview?.title || 'Payment screenshot'}
        url={preview?.url || null}
        kind="image"
      />
    </WorkspaceShell>
  );
}
