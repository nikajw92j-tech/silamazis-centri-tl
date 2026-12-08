import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
import clsx from 'clsx';
import type { AppointmentStatus } from '../lib/types';
import { STATUS_LABEL } from '../lib/format';

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <h1 className="font-serif text-2xl text-ink sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1.5 text-sm text-ink-400">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const STATUS_STYLE: Record<AppointmentStatus, string> = {
  new: 'bg-amber-50 text-amber-800 ring-amber-200',
  confirmed: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  rejected: 'bg-red-50 text-red-700 ring-red-200',
  completed: 'bg-slate-100 text-slate-700 ring-slate-200',
};
const STATUS_DOT: Record<AppointmentStatus, string> = {
  new: 'bg-amber-500',
  confirmed: 'bg-emerald-500',
  rejected: 'bg-red-500',
  completed: 'bg-slate-400',
};

export function StatusBadge({ status }: { status: AppointmentStatus }) {
  return (
    <span className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 ring-inset', STATUS_STYLE[status])}>
      <span className={clsx('h-1.5 w-1.5 rounded-full', STATUS_DOT[status])} />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative">
      <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-300" />
      <input type="search" className="a-input pl-10" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </div>
  );
}

export function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-ivory-200 text-ink-400">{icon}</span>
      <p className="mt-4 font-serif text-lg text-ink">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-ink-400">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Pill({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'gold' | 'green' | 'red' }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium',
        tone === 'neutral' && 'bg-ink/5 text-ink-500',
        tone === 'gold' && 'bg-gold/10 text-gold-dark',
        tone === 'green' && 'bg-emerald-50 text-emerald-700',
        tone === 'red' && 'bg-red-50 text-red-700',
      )}
    >
      {children}
    </span>
  );
}

/** Notifies the sidebar to refresh its counters. */
export const refreshBadges = () => window.dispatchEvent(new Event('admin:refresh-badges'));

/** Escapes characters that have meaning inside PostgREST `or=(...)` filters. */
export const pgSafe = (s: string) => s.replace(/[%,()*\\:."]/g, ' ').trim();
