/** Shared button styles so every dialog action looks the same. */
export const btn = {
  primary:
    'inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent-strong px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:bg-line-strong disabled:text-ink-5 disabled:shadow-none',
  secondary:
    'inline-flex items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface-2 px-3.5 py-2 text-xs font-medium text-ink-2 transition-colors hover:border-accent/50 hover:bg-surface-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
  danger:
    'inline-flex items-center justify-center gap-1.5 rounded-lg bg-danger px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger',
} as const;

