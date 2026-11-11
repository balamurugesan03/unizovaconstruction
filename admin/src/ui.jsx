import { useEffect } from 'react';
import { Loader2, X } from 'lucide-react';
import { cn } from './lib';

const BTN = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 shadow-sm shadow-brand-600/20',
  secondary: 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
  danger: 'bg-red-600 text-white hover:bg-red-700',
  ghost: 'text-slate-600 hover:bg-slate-100',
  soft: 'bg-brand-50 text-brand-800 hover:bg-brand-100',
};

export function Button({ variant = 'primary', size = 'md', loading, icon: Icon, className, children, ...p }) {
  return (
    <button
      type="button"
      {...p}
      disabled={loading || p.disabled}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-60',
        size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3.5 text-sm',
        BTN[variant],
        className,
      )}>
      {loading ? <Loader2 className="size-4 animate-spin" /> : Icon && <Icon className="size-4" />}
      {children}
    </button>
  );
}

export const Field = ({ label, hint, className, children }) => (
  <label className={cn('block', className)}>
    {label && <span className="label">{label}</span>}
    {children}
    {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
  </label>
);

export const Input = (p) => <input {...p} className={cn('input', p.className)} />;
export const Textarea = (p) => <textarea rows={3} {...p} className={cn('input', p.className)} />;
export const Select = ({ options = [], placeholder, ...p }) => (
  <select {...p} className={cn('input', p.className)}>
    {placeholder !== undefined && <option value="">{placeholder}</option>}
    {options.map((o) => (typeof o === 'string' ? <option key={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
  </select>
);

export const Card = ({ className, children }) => <div className={cn('card', className)}>{children}</div>;
export const CardHeader = ({ title, subtitle, icon: Icon, action }) => (
  <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3.5">
    {Icon && <div className="flex size-8 items-center justify-center rounded-lg bg-brand-50 text-brand-700"><Icon className="size-4" /></div>}
    <div className="min-w-0 flex-1">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
    </div>
    {action}
  </div>
);

const TONES = {
  slate: 'bg-slate-100 text-slate-600',
  green: 'bg-emerald-50 text-emerald-700',
  brand: 'bg-brand-100 text-brand-800',
  blue: 'bg-blue-50 text-blue-700',
  amber: 'bg-amber-50 text-amber-700',
  red: 'bg-red-50 text-red-700',
};
export const Badge = ({ tone = 'slate', children }) => <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap', TONES[tone])}>{children}</span>;

export function Modal({ open, onClose, title, subtitle, wide, children, footer }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 backdrop-blur-sm sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cn('card my-auto w-full shrink-0', wide ? 'max-w-3xl' : 'max-w-lg')}>
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex-1">
            <h2 className="font-semibold text-slate-900">{title}</h2>
            {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100"><X className="size-4" /></button>
        </div>
        <div className="p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export const PageHeader = ({ title, description, actions }) => (
  <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 className="text-xl font-bold tracking-tight text-slate-900">{title}</h1>
      {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
    </div>
    <div className="flex gap-2">{actions}</div>
  </div>
);

export const Spinner = () => <div className="flex justify-center py-16"><Loader2 className="size-6 animate-spin text-brand-600" /></div>;
export const Empty = ({ children }) => <p className="px-5 py-10 text-center text-sm text-slate-400">{children}</p>;
export const ErrorBox = ({ children }) => (children ? <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{children}</div> : null);

export const Stat = ({ label, value, icon: Icon, tone = 'brand', sub }) => (
  <Card className="p-4">
    <div className="flex items-center justify-between">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      {Icon && <Icon className={cn('size-4', tone === 'red' ? 'text-red-500' : tone === 'amber' ? 'text-amber-500' : 'text-brand-600')} />}
    </div>
    <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">{value}</p>
    {sub && <p className="mt-0.5 text-xs text-slate-400">{sub}</p>}
  </Card>
);

/** Company logo, or its initial on the company theme colour. */
export const CompanyAvatar = ({ company, className = 'size-9' }) =>
  company?.logo ? (
    <img src={company.logo} alt="" className={cn('shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5', className)} />
  ) : (
    <div className={cn('flex shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white', className)} style={{ background: company?.themeColor || '#16a34a' }}>
      {(company?.name || '?')[0].toUpperCase()}
    </div>
  );
