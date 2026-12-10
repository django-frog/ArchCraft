import { useEffect, useRef, type ReactNode } from 'react';
import { X, type LucideIcon } from 'lucide-react';

type Tone = 'accent' | 'success' | 'danger' | 'warning';
type Size = 'sm' | 'md' | 'lg' | 'xl';

const SIZES: Record<Size, string> = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
  xl: 'max-w-5xl',
};

const TONES: Record<Tone, { tile: string; ring: string; glow: string }> = {
  accent: { tile: 'bg-accent/12 text-accent ring-accent/25', ring: 'border-line-strong/70', glow: 'from-accent/10' },
  success: { tile: 'bg-success/12 text-success ring-success/30', ring: 'border-success/35', glow: 'from-success/10' },
  danger: { tile: 'bg-danger/12 text-danger ring-danger/30', ring: 'border-danger/35', glow: 'from-danger/10' },
  warning: { tile: 'bg-warning/12 text-warning ring-warning/30', ring: 'border-warning/35', glow: 'from-warning/10' },
};

interface ModalProps {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  /** Small pill next to the title, e.g. a count. */
  badge?: string;
  tone?: Tone;
  size?: Size;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Remove the default body padding (for content that manages its own layout). */
  flush?: boolean;
}

const FOCUSABLE = 'a[href],button:not([disabled]),textarea,input:not([type="hidden"]),select,[tabindex]:not([tabindex="-1"])';

export default function Modal({ title, subtitle, icon: Icon, badge, tone = 'accent', size = 'md', onClose, children, footer, flush }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const t = TONES[tone];

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    // Land on the first field if there is one, otherwise on the panel itself.
    const firstField = panel?.querySelector<HTMLElement>('[data-autofocus], input:not([readonly]):not([type="hidden"]), textarea:not([readonly])');
    (firstField ?? panel)?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      previous?.focus?.({ preventScroll: true });
    };
  }, [onClose]);

  return (
    <div
      data-shortcut-scope="modal"
      className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4 backdrop-blur-md sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`modal-panel relative flex max-h-[90vh] w-full ${SIZES[size]} flex-col overflow-hidden rounded-2xl border ${t.ring} bg-surface shadow-[0_28px_90px_-18px_rgba(0,0,0,0.65)] outline-none`}
      >
        <header className={`relative flex items-start gap-3.5 border-b border-line bg-gradient-to-b ${t.glow} to-transparent px-6 py-4`}>
          {Icon && (
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${t.tile}`}>
              <Icon size={19} />
            </span>
          )}
          <div className="min-w-0 flex-1 pt-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold leading-tight tracking-tight text-ink">{title}</h2>
              {badge && <span className="rounded-full border border-line-strong/70 bg-surface-2 px-2 py-0.5 text-[10px] font-medium text-ink-4">{badge}</span>}
            </div>
            {subtitle && <p className="mt-1 text-xs leading-relaxed text-ink-4">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 -mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-5 transition-colors hover:bg-surface-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            <X size={17} />
          </button>
        </header>

        <div className={`min-h-0 flex-1 overflow-y-auto ${flush ? '' : 'p-6'}`}>{children}</div>

        {footer && <footer className="flex flex-wrap items-center justify-end gap-2.5 border-t border-line bg-surface-2/50 px-6 py-3.5">{footer}</footer>}
      </div>
    </div>
  );
}
