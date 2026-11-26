export type Theme = 'dark' | 'light';

/** Shared with the persisted UI preferences store and the no-flash boot script. */
export const THEME_STORAGE_KEY = 'aws-archcraft-ui-preferences-v1';

// The existing look is the dark default; new visitors only get light when their
// OS explicitly asks for it.
export const DEFAULT_THEME: Theme = 'dark';

export const isTheme = (value: unknown): value is Theme => value === 'dark' || value === 'light';

/** Values that Tailwind cannot read from a CSS variable (React Flow props, etc.). */
export const THEME_RUNTIME: Record<
  Theme,
  {
    gridDot: string;
    minimapMask: string;
    nodeFallback: string;
    resizerHandle: string;
    resizerViolet: string;
    resizerCyan: string;
    resizerAmber: string;
  }
> = {
  dark: {
    gridDot: '#1e293b',
    minimapMask: 'rgba(9, 13, 22, 0.75)',
    nodeFallback: '#475569',
    resizerHandle: '#0f172a',
    resizerViolet: '#a78bfa',
    resizerCyan: '#22d3ee',
    resizerAmber: '#fbbf24',
  },
  light: {
    gridDot: '#cbd5e1',
    minimapMask: 'rgba(248, 250, 252, 0.75)',
    nodeFallback: '#94a3b8',
    resizerHandle: '#ffffff',
    resizerViolet: '#7c3aed',
    resizerCyan: '#0891b2',
    resizerAmber: '#d97706',
  },
};

/** Read the saved preference, falling back to the OS setting then to dark. */
export function resolveInitialTheme(): Theme {
  if (typeof window === 'undefined') return DEFAULT_THEME;

  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    const saved = raw ? (JSON.parse(raw) as { state?: { theme?: unknown } })?.state?.theme : undefined;
    if (isTheme(saved)) return saved;
  } catch {
    // Corrupt or inaccessible storage should never break the app.
  }

  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : DEFAULT_THEME;
}

/** Keep the document (native form controls, scrollbars, React Flow) in sync. */
export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
}

/**
 * Service colors live in the catalog as bright brand hexes, which read well on
 * dark cards but fail contrast on white. Darken them slightly for light mode.
 */
export function serviceTextColor(color: string, theme: Theme): string {
  return theme === 'light' ? `color-mix(in srgb, ${color} 62%, #0f172a)` : color;
}
