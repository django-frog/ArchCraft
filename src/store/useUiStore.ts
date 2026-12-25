import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { applyTheme, isTheme, resolveInitialTheme, THEME_STORAGE_KEY, type Theme } from '../theme';

export type PanelMode = 'pinned' | 'auto' | 'hidden';
export type WorkspacePanel = 'palette' | 'inspector';

type PanelModes = Record<WorkspacePanel, PanelMode>;

interface UiState {
  panelModes: PanelModes;
  theme: Theme;
  onboardingDismissed: boolean;
  setPanelMode: (panel: WorkspacePanel, mode: PanelMode) => void;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  setOnboardingDismissed: (dismissed: boolean) => void;
}

// Auto-hide the sidebars so the diagram gets the space by default.
export const DEFAULT_PANEL_MODES: PanelModes = {
  palette: 'auto',
  inspector: 'auto',
};

const isPanelMode = (value: unknown): value is PanelMode =>
  value === 'pinned' || value === 'auto' || value === 'hidden';

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      panelModes: DEFAULT_PANEL_MODES,
      theme: resolveInitialTheme(),
      onboardingDismissed: false,
      setPanelMode: (panel, mode) =>
        set((state) => ({ panelModes: { ...state.panelModes, [panel]: mode } })),
      setTheme: (theme) => {
        applyTheme(theme);
        set({ theme });
      },
      toggleTheme: () => {
        const next: Theme = get().theme === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        set({ theme: next });
      },
      setOnboardingDismissed: (onboardingDismissed) => set({ onboardingDismissed }),
    }),
    {
      name: THEME_STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        panelModes: state.panelModes,
        theme: state.theme,
        onboardingDismissed: state.onboardingDismissed,
      }),
      // Ignore unknown/corrupt values so a stale preference cannot hide a panel forever.
      merge: (persisted, current) => {
        const saved = persisted as
          | { panelModes?: Partial<PanelModes>; theme?: unknown; onboardingDismissed?: unknown }
          | undefined;
        const panelModes = { ...DEFAULT_PANEL_MODES };
        const theme = isTheme(saved?.theme) ? saved.theme : current.theme;
        const onboardingDismissed =
          typeof saved?.onboardingDismissed === 'boolean' ? saved.onboardingDismissed : false;

        if (saved?.panelModes) {
          (Object.keys(DEFAULT_PANEL_MODES) as WorkspacePanel[]).forEach((panel) => {
            const mode = saved.panelModes?.[panel];
            if (isPanelMode(mode)) panelModes[panel] = mode;
          });
        }

        return { ...current, panelModes, theme, onboardingDismissed };
      },
    }
  )
);
