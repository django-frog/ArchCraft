import { ScanEye } from 'lucide-react';
import { MIN_DESKTOP_WIDTH } from '../hooks/useIsSmallScreen';

export default function ReadOnlyNotice() {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-30 flex justify-center px-3 pt-3" role="status">
      <div className="pointer-events-auto w-full max-w-md rounded-xl border border-accent/40 bg-surface/95 px-3 py-2.5 shadow-lg shadow-shadow backdrop-blur">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
            <ScanEye size={15} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-ink">Read-only preview</span>
              <span className="rounded-full border border-line-strong bg-surface-3 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-ink-4">
                Small screen
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-3">
              You can pan and zoom the diagram, but editing is disabled. Open it on a screen at least{' '}
              {MIN_DESKTOP_WIDTH}px wide to make changes.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
