import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
} from 'react';

export const INPUT_CLASS =
  'w-full rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-accent/60';

export const SELECT_CLASS =
  'rounded-md border border-ink-700 bg-ink-900 px-2 py-1.5 text-sm text-slate-200 outline-none';

const FIELD_LABEL_CLASS = 'mb-1 block text-xs uppercase tracking-wide text-slate-500';

export function Button({
  variant = 'ghost',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' }) {
  const styles = {
    primary: 'bg-accent text-ink-950 hover:bg-accent-soft font-medium',
    ghost: 'bg-ink-800 text-slate-200 hover:bg-ink-700',
    danger: 'bg-transparent text-rose-400 hover:bg-rose-500/10',
  }[variant];
  return (
    <button
      {...props}
      className={`rounded-md px-3 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${styles} ${className}`}
    />
  );
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'ok' | 'warn' | 'err' | 'info';
}) {
  const styles = {
    neutral: 'bg-ink-700 text-slate-300',
    ok: 'bg-emerald-500/15 text-emerald-300',
    warn: 'bg-amber-500/15 text-amber-300',
    err: 'bg-rose-500/15 text-rose-300',
    info: 'bg-sky-500/15 text-sky-300',
  }[tone];
  return (
    <span className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${styles}`}>{children}</span>
  );
}

export function Field({
  label,
  hint,
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className={FIELD_LABEL_CLASS}>{label}</span>
      <input {...props} className={INPUT_CLASS} />
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function SelectField({
  label,
  className = '',
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  return (
    <label className={`block ${className}`}>
      <span className={FIELD_LABEL_CLASS}>{label}</span>
      <select {...props} className={`w-full ${SELECT_CLASS}`}>
        {children}
      </select>
    </label>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-ink-700 p-10 text-center">
      <p className="text-sm font-medium text-slate-300">{title}</p>
      {children && <p className="max-w-md text-sm text-slate-500">{children}</p>}
    </div>
  );
}

export function Stub({ stage, title, children }: { stage: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 rounded-lg border border-ink-800 bg-ink-900/40 p-10 text-center">
      <Badge tone="info">{stage}</Badge>
      <p className="text-lg font-medium text-slate-200">{title}</p>
      {children && <p className="max-w-lg text-sm leading-relaxed text-slate-500">{children}</p>}
    </div>
  );
}
