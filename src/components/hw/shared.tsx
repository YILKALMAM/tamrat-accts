import React from 'react';
import { AlertCircle, CheckCircle2, HelpCircle, AlertTriangle, X } from 'lucide-react';

export type HwStatus = 'good' | 'warning' | 'problem' | 'no_data';

export const STATUS_META: Record<HwStatus, { word: string; text: string; dot: string; bar: string; icon: React.FC<{ className?: string }> }> = {
  good: {
    word: 'Good',
    text: 'text-emerald-700',
    dot: 'bg-emerald-600',
    bar: 'bg-emerald-600',
    icon: CheckCircle2,
  },
  warning: {
    word: 'Warning',
    text: 'text-amber-700',
    dot: 'bg-amber-500',
    bar: 'bg-amber-500',
    icon: AlertTriangle,
  },
  problem: {
    word: 'Problem',
    text: 'text-red-700',
    dot: 'bg-red-600',
    bar: 'bg-red-600',
    icon: AlertCircle,
  },
  no_data: {
    word: 'No data',
    text: 'text-slate-600',
    dot: 'bg-slate-400',
    bar: 'bg-slate-400',
    icon: HelpCircle,
  },
};

export const StatusLabel: React.FC<{ status: HwStatus; customWord?: string; size?: 'sm' | 'md' }> = ({
  status,
  customWord,
  size = 'sm',
}) => {
  const meta = STATUS_META[status] || STATUS_META.no_data;
  const word = customWord || meta.word;
  return (
    <span className={`inline-flex items-center gap-1.5 font-semibold whitespace-nowrap ${meta.text} ${size === 'md' ? 'text-sm' : 'text-xs'}`}>
      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${meta.dot}`} aria-hidden="true" />
      {word}
    </span>
  );
};

export const ExampleLabel: React.FC<{ show?: boolean }> = ({ show }) => {
  if (!show) return null;
  return <span className="text-xs font-medium text-slate-500">Example</span>;
};

export function formatEtb(amount: number | undefined | null): string {
  const n = Number(amount || 0);
  return `ETB ${n.toLocaleString('en-US', { maximumFractionDigits: n % 1 === 0 ? 0 : 2 })}`;
}

export function formatEtbExact(amount: number | undefined | null): string {
  const n = Number(amount || 0);
  return `ETB ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatStorage(gb: number): string {
  if (gb >= 1000) return `${(gb / 1000).toFixed(gb % 1000 === 0 ? 0 : 1)} TB`;
  return `${Math.round(gb).toLocaleString('en-US')} GB`;
}

export function formatBandwidth(mbps: number): string {
  if (mbps >= 1000) return `${(mbps / 1000).toFixed(mbps % 1000 === 0 ? 0 : 1)} Gbps`;
  return `${Math.round(mbps).toLocaleString('en-US')} Mbps`;
}

export const UsageBar: React.FC<{ pct: number | null | undefined; status: HwStatus }> = ({ pct, status }) => {
  const safe = pct === null || pct === undefined ? 0 : Math.min(100, Math.max(0, Math.round(pct)));
  const meta = STATUS_META[status] || STATUS_META.no_data;
  return (
    <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
      <div
        className={`h-full rounded-full transition-all duration-300 ${pct === null || pct === undefined ? 'bg-slate-300' : meta.bar}`}
        style={{ width: `${pct === null || pct === undefined ? 0 : safe}%` }}
      />
    </div>
  );
};

export const ORDER_STEPS: Array<{ key: string; label: string }> = [
  { key: 'ordered', label: 'Ordered' },
  { key: 'checked', label: 'Checked' },
  { key: 'approved', label: 'Approved' },
  { key: 'setup', label: 'Set up' },
  { key: 'active', label: 'Active' },
];

export const OrderProgressSteps: React.FC<{ step: string }> = ({ step }) => {
  const currentIdx = ORDER_STEPS.findIndex((s) => s.key === step);
  const isStopped = step === 'stopped';
  const isReleased = step === 'released';

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        {ORDER_STEPS.map((s, idx) => {
          const isDone = currentIdx > idx || (step === 'active' && idx === 4);
          const isCurrent = currentIdx === idx && step !== 'active';
          const textCls = isDone
            ? 'text-emerald-700 font-semibold'
            : isCurrent
              ? 'text-[#0F172A] font-bold underline underline-offset-4'
              : 'text-slate-400';
          return (
            <React.Fragment key={s.key}>
              <span className={textCls}>{s.label}</span>
              {idx < ORDER_STEPS.length - 1 && <span className="text-slate-300" aria-hidden="true">&gt;</span>}
            </React.Fragment>
          );
        })}
        {isStopped && <span className="text-amber-700 font-semibold ml-1">· Stopped</span>}
        {isReleased && <span className="text-slate-500 font-semibold ml-1">· Released</span>}
      </div>
    </div>
  );
};

export const ErrorNotice: React.FC<{ message: string | null; onDismiss?: () => void }> = ({ message, onDismiss }) => {
  if (!message) return null;
  return (
    <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start justify-between gap-3 text-red-900">
      <div className="flex items-start gap-2.5">
        <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
        <div className="text-sm leading-relaxed">
          <p className="font-semibold">Something went wrong</p>
          <p className="text-red-800 mt-0.5">{message}</p>
        </div>
      </div>
      {onDismiss && (
        <button
          onClick={onDismiss}
          className="text-red-700 hover:text-red-900 p-1 rounded-lg hover:bg-red-100"
          aria-label="Close message"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};

export const SuccessNotice: React.FC<{ message: string | null; onDismiss?: () => void }> = ({ message, onDismiss }) => {
  if (!message) return null;
  return (
    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-start justify-between gap-3 text-emerald-900">
      <div className="flex items-start gap-2.5">
        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
        <p className="text-sm font-medium">{message}</p>
      </div>
      {onDismiss && (
        <button
          onClick={onDismiss}
          className="text-emerald-700 hover:text-emerald-900 p-1 rounded-lg hover:bg-emerald-100"
          aria-label="Close message"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, description, actionLabel, onAction }) => (
  <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
    <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
    <p className="text-sm text-slate-600 mt-2 max-w-md mx-auto leading-relaxed">{description}</p>
    {actionLabel && onAction && (
      <button
        onClick={onAction}
        className="mt-5 px-5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export const ConfirmModal: React.FC<{
  open: boolean;
  title?: string;
  description: string;
  confirmLabel: string;
  tone?: 'danger' | 'warning';
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ open, title = 'Are you sure?', description, confirmLabel, tone = 'danger', busy, onCancel, onConfirm }) => {
  if (!open) return null;
  const confirmCls =
    tone === 'danger'
      ? 'bg-red-600 hover:bg-red-700 text-white'
      : 'bg-amber-600 hover:bg-amber-700 text-white';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl">
        <h3 className="text-xl font-semibold text-slate-900">{title}</h3>
        <p className="text-sm text-slate-600 mt-2 leading-relaxed">{description}</p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`px-4 py-2.5 rounded-lg text-sm font-semibold disabled:opacity-50 ${confirmCls}`}
          >
            {busy ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
