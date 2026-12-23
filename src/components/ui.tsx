import { X, Download, ShieldCheck, AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { ApplicationStatus, CommissionStatus, SubscriptionStatus } from '../lib/types';

export function StatusLabel({
  status,
  kind = 'application',
}: {
  status: ApplicationStatus | SubscriptionStatus | CommissionStatus | 'open' | 'closed';
  kind?: 'application' | 'subscription' | 'commission' | 'job';
}) {
  const map: Record<string, { label: string; className: string }> = {
    interested: { label: 'Interested', className: 'text-slate-700 dark:text-slate-300' },
    shortlisted: { label: 'Shortlisted', className: 'text-blue-700 dark:text-blue-400' },
    forwarded: { label: 'Forwarded', className: 'text-indigo-700 dark:text-indigo-400' },
    interviewing: { label: 'Interviewing', className: 'text-amber-700 dark:text-amber-400' },
    hired: { label: 'Hired', className: 'text-emerald-700 dark:text-emerald-400' },
    rejected: { label: 'Rejected', className: 'text-red-700 dark:text-red-400' },
    pending: { label: 'Pending', className: 'text-amber-700 dark:text-amber-400' },
    active: { label: 'Active', className: 'text-emerald-700 dark:text-emerald-400' },
    expired: { label: 'Expired', className: 'text-slate-500 dark:text-slate-400' },
    invoiced: { label: 'Invoiced', className: 'text-blue-700 dark:text-blue-400' },
    paid: { label: 'Paid', className: 'text-emerald-700 dark:text-emerald-400' },
    open: { label: 'Open', className: 'text-emerald-700 dark:text-emerald-400' },
    closed: { label: 'Closed', className: 'text-slate-500 dark:text-slate-400' },
  };
  const cfg = map[status] || { label: status, className: 'text-slate-700 dark:text-slate-300' };

  const icon =
    kind === 'subscription' || kind === 'commission' ? (
      status === 'active' || status === 'paid' ? (
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
      ) : status === 'rejected' ? (
        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <Clock className="h-3.5 w-3.5 shrink-0" />
      )
    ) : null;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${cfg.className}`}>
      {icon}
      {cfg.label}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      onClick={onClose}
    >
      <div
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
          <div className="min-w-0">
            <h2 id="modal-title" className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              {title}
            </h2>
            {description && (
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

export function FilePreviewModal({
  open,
  onClose,
  title,
  url,
  kind,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  url: string | null;
  kind: 'pdf' | 'image';
}) {
  if (!open || !url) return null;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description="Temporary signed preview link (expires in 5 minutes)."
      maxWidth="max-w-4xl"
    >
      <div className="flex items-center justify-between gap-3 pb-3 mb-3 border-b border-slate-200 dark:border-slate-800">
        <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
          Private bucket access verified
        </span>
        <a
          href={url}
          download={kind === 'pdf' ? 'resume.pdf' : 'payment-proof'}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          Download file
        </a>
      </div>
      {kind === 'pdf' ? (
        <iframe
          src={url}
          title={title}
          className="w-full h-[65vh] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
        />
      ) : (
        <div className="flex justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4">
          <img
            src={url}
            alt={title}
            className="max-h-[65vh] w-auto rounded object-contain"
          />
        </div>
      )}
    </Modal>
  );
}

export function SkeletonRows({ count = 4 }: { count?: number }) {
  return (
    <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="p-5 animate-pulse flex flex-col gap-3">
          <div className="h-4 w-1/3 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-3 w-2/3 rounded bg-slate-100 dark:bg-slate-800/70" />
          <div className="h-3 w-1/2 rounded bg-slate-100 dark:bg-slate-800/70" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-6 py-12 text-center">
      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
        {title}
      </h3>
      <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
        {description}
      </p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function SkillsInput({
  value,
  onChange,
  placeholder = 'Add a skill and press Enter (e.g. TypeScript)',
}: {
  value: string[];
  onChange: (skills: string[]) => void;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState('');

  const addSkill = (raw: string) => {
    const cleaned = raw.trim();
    if (!cleaned) return;
    if (value.some((s) => s.toLowerCase() === cleaned.toLowerCase())) {
      setDraft('');
      return;
    }
    onChange([...value, cleaned]);
    setDraft('');
  };

  return (
    <div>
      <div className="flex gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              addSkill(draft);
            }
          }}
          placeholder={placeholder}
          className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => addSkill(draft)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
        >
          Add skill
        </button>
      </div>
      {value.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
          {value.map((skill) => (
            <span
              key={skill}
              className="inline-flex items-center gap-1.5 text-sm text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700 pb-0.5"
            >
              <span>{skill}</span>
              <button
                type="button"
                onClick={() => onChange(value.filter((s) => s !== skill))}
                aria-label={`Remove ${skill}`}
                className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
