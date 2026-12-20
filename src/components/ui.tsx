// Small shadcn-style primitives, styled with Tailwind + theme variables.
import { forwardRef, useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import clsx from 'clsx';

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean; accent?: boolean };

export const Button = forwardRef<HTMLButtonElement, BtnProps>(({ className, on, accent, ...p }, ref) => (
  <button ref={ref} type="button" className={clsx('tb-btn', accent && 'accent', className)} data-on={on ? 'true' : undefined} {...p} />
));

export function Popover({ open, onClose, children, className }: { open: boolean; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    setTimeout(() => document.addEventListener('mousedown', f));
    document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', f); document.removeEventListener('keydown', k); };
  }, [open, onClose]);
  if (!open) return null;
  return <div ref={ref} className={clsx('popover absolute z-40', className)}>{children}</div>;
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map(o => (
        <button key={o.value} type="button" data-on={o.value === value ? 'true' : undefined} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function MenuItem({ children, onClick, hint }: { children: ReactNode; onClick: () => void; hint?: string }) {
  return (
    <button type="button" onClick={onClick} className="side-item justify-between" style={{ padding: '6px 10px' }}>
      <span>{children}</span>
      {hint && <span className="muted text-[11px]">{hint}</span>}
    </button>
  );
}
