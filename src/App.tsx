import { useEffect, useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { AlertOctagon, CircleCheck, ExternalLink, Minimize2, X } from 'lucide-react';
import AdvisorDrawer from './components/AdvisorDrawer';
import CanvasBoard from './components/CanvasBoard';
import ChallengePanel from './components/ChallengePanel';
import DockPanel from './components/DockPanel';
import ExportModal from './components/ExportModal';
import InspectorPanel from './components/InspectorPanel';
import OnboardingView from './components/OnboardingView';
import ReadOnlyNotice from './components/ReadOnlyNotice';
import SecurityGroupModal from './components/SecurityGroupModal';
import Sidebar from './components/Sidebar';
import TopToolbar from './components/TopToolbar';
import { useIsSmallScreen } from './hooks/useIsSmallScreen';
import { getChallenge } from './data/challengeRegistry';
import { useArchStore } from './store/useArchStore';
import { useUiStore } from './store/useUiStore';
import { applyTheme } from './theme';
import ConfirmHost from './components/ui/ConfirmHost';
import { confirmDialog } from './store/useConfirmStore';
import { decodeProjectFromUrlHash, parseAndValidateProject } from './utils/projectSerializer';
import { readArchSessionState, shouldShowOnboardingOnBoot } from './utils/onboarding';
import { confirmAndClearCanvas } from './utils/canvasReset';

interface HashBanner {
  kind: 'success' | 'error';
  message: string;
}

export default function App() {
  const importProject = useArchStore((s) => s.importProject);
  const initializePricing = useArchStore((s) => s.initializePricing);
  const loadScenario = useArchStore((s) => s.loadScenario);
  const clearCanvas = useArchStore((s) => s.clearCanvas);
  const theme = useUiStore((s) => s.theme);
  const setOnboardingDismissed = useUiStore((s) => s.setOnboardingDismissed);
  const readOnly = useIsSmallScreen();
  const [securityGroupsOpen, setSecurityGroupsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [advisorOpen, setAdvisorOpen] = useState(false);
  const [challengeOpen, setChallengeOpen] = useState(false);
  const [activeChallengeId, setActiveChallengeId] = useState<string | null>(null);
  const [hashBanner, setHashBanner] = useState<HashBanner | null>(null);
  // A shared link with a saved camera must not be overridden by the canvas's initial fitView.
  const [skipInitialFitView] = useState(() => {
    const result = decodeProjectFromUrlHash(window.location.hash);
    return Boolean(result?.valid && result.project?.architecture.viewport);
  });
  const [focusMode, setFocusMode] = useState(false);
  const [exitPillVisible, setExitPillVisible] = useState(true);
  const [onboardingOpen, setOnboardingOpen] = useState(() =>
    shouldShowOnboardingOnBoot({
      dismissed: useUiStore.getState().onboardingDismissed,
      location: window.location,
      readSessionState: readArchSessionState,
    })
  );
  // Focus mode is a desktop-only presentation state; review mode always shows the normal canvas.
  const editorFocusMode = focusMode && !readOnly;

  // The store toggles the document theme immediately; this also covers rehydration
  // of a saved preference and any theme changed in another tab.
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // Load the weekly synced AWS rate file at startup. Built-in us-east-1 rates
  // remain active if the fetch fails (offline / static host without the file).
  useEffect(() => {
    void initializePricing();
  }, [initializePricing]);

  // Load a shared architecture from the URL hash on mount and on later hash changes.
  useEffect(() => {
    const loadFromHash = () => {
      const result = decodeProjectFromUrlHash(window.location.hash);
      if (!result) return;

      setOnboardingOpen(false);
      if (result.valid && result.project) {
        importProject(result.project);
        // Strip the hash without reloading so subsequent local edits persist cleanly.
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        setHashBanner({
          kind: 'success',
          message: `Loaded shared architecture: ${result.project.metadata.projectName}`,
        });
      } else {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        setHashBanner({
          kind: 'error',
          message: result.error || 'Failed to load the shared architecture link.',
        });
      }
    };

    loadFromHash();
    window.addEventListener('hashchange', loadFromHash);
    return () => window.removeEventListener('hashchange', loadFromHash);
  }, [importProject]);

  // Load a named example via ?example=<name> unless a share hash takes precedence.
  useEffect(() => {
    if (window.location.hash.startsWith('#arch=')) return;

    const example = new URLSearchParams(window.location.search).get('example');
    if (!example) return;

    let cancelled = false;
    void (async () => {
      // Only simple names are accepted so the query cannot escape the examples folder.
      if (!/^[a-zA-Z0-9_-]+$/.test(example)) {
        setHashBanner({ kind: 'error', message: `Invalid example name "${example}".` });
        return;
      }

      try {
        const response = await fetch(`./examples/${example}.json`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = parseAndValidateProject(await response.text());
        if (cancelled) return;

        if (!result.valid || !result.project) {
          setHashBanner({
            kind: 'error',
            message: result.error || `Failed to load example architecture "${example}".`,
          });
          return;
        }

        importProject(result.project);
        setHashBanner({
          kind: 'success',
          message: `Loaded example architecture: ${result.project.metadata.projectName}`,
        });
      } catch {
        if (!cancelled) {
          setHashBanner({ kind: 'error', message: `Could not load example architecture "${example}".` });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [importProject]);

  // A direct link (?challenge=<id>) launches that lab.
  useEffect(() => {
    if (window.location.hash.startsWith('#arch=')) return;
    const requested = getChallenge(new URLSearchParams(window.location.search).get('challenge'));
    if (!requested) return;

    loadScenario(requested.createScenario());
    setActiveChallengeId(requested.id);
    setChallengeOpen(true);
  }, [loadScenario]);

  // Auto-dismiss the brief success toast; error banners stay until dismissed.
  useEffect(() => {
    if (hashBanner?.kind !== 'success') return;
    const timer = window.setTimeout(() => setHashBanner(null), 4000);
    return () => window.clearTimeout(timer);
  }, [hashBanner]);

  // Escape always returns from the design-only view.
  useEffect(() => {
    if (!editorFocusMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFocusMode(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editorFocusMode]);

  // The exit control fades out after inactivity so screenshots stay clean.
  useEffect(() => {
    if (!editorFocusMode) return;
    let timer = window.setTimeout(() => setExitPillVisible(false), 2500);
    const reveal = () => {
      setExitPillVisible(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setExitPillVisible(false), 2500);
    };
    window.addEventListener('mousemove', reveal);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousemove', reveal);
    };
  }, [editorFocusMode]);

  const openChallenge = () => {
    setSecurityGroupsOpen(false);
    setExportOpen(false);
    setAdvisorOpen(false);
    setChallengeOpen(true);
  };

  const dismissOnboarding = () => {
    setOnboardingDismissed(true);
    setOnboardingOpen(false);
  };

  const startFromBlankCanvas = () => {
    dismissOnboarding();
    clearCanvas();
  };

  const openChallengesFromOnboarding = () => {
    dismissOnboarding();
    openChallenge();
  };

  // An empty id returns to the challenge list without touching the canvas.
  const selectChallenge = async (id: string) => {
    const challenge = getChallenge(id);
    if (!challenge) {
      setActiveChallengeId(null);
      return;
    }
    if (
      useArchStore.getState().nodes.length > 0 &&
      !(await confirmDialog({
        title: 'Start this challenge?',
        message: `"${challenge.title}" replaces everything on the current canvas. Export your work first if you want to keep it.`,
        confirmLabel: 'Start challenge',
        danger: true,
      }))
    ) {
      return;
    }
    loadScenario(challenge.createScenario());
    setActiveChallengeId(challenge.id);
  };

  const enterFocusMode = () => {
    setSecurityGroupsOpen(false);
    setExportOpen(false);
    setAdvisorOpen(false);
    setChallengeOpen(false);
    setHashBanner(null);
    setExitPillVisible(true);
    setFocusMode(true);
  };

  if (onboardingOpen) {
    return (
      <OnboardingView
        onOpenChallenges={openChallengesFromOnboarding}
        onStartBlank={startFromBlankCanvas}
        onDismiss={dismissOnboarding}
      />
    );
  }

  return (
    <ReactFlowProvider>
      <div className="flex h-full w-full flex-col overflow-hidden bg-canvas text-ink">
        {readOnly && <ReadOnlyNotice />}

        {!editorFocusMode && !readOnly && (
          <TopToolbar
            onOpenSecurityGroups={() => setSecurityGroupsOpen(true)}
            onOpenExport={() => setExportOpen(true)}
            onOpenAdvisor={() => setAdvisorOpen(true)}
            onOpenChallenge={openChallenge}
            onOpenOnboarding={() => setOnboardingOpen(true)}
            onClearCanvas={() => void confirmAndClearCanvas()}
            onToggleFocus={enterFocusMode}
          />
        )}

        <div className="flex min-h-0 flex-1">
          {!editorFocusMode && !readOnly && (
            <DockPanel side="left" panel="palette" label="Service Palette" widthClass="w-64">
              <Sidebar />
            </DockPanel>
          )}
          <main className="relative min-w-0 flex-1">
            <CanvasBoard focusMode={editorFocusMode} readOnly={readOnly} skipInitialFitView={skipInitialFitView} />
          </main>
          {!editorFocusMode && !readOnly && challengeOpen && (
            <ChallengePanel
              challengeId={activeChallengeId}
              onSelect={selectChallenge}
              onClose={() => setChallengeOpen(false)}
            />
          )}
          {!editorFocusMode && !readOnly && (
            <DockPanel side="right" panel="inspector" label="Inspector" widthClass="w-80">
              <InspectorPanel />
            </DockPanel>
          )}
        </div>

        {!editorFocusMode && !readOnly && (
          <footer className="flex h-6 shrink-0 items-center justify-center gap-2 border-t border-line bg-surface text-[10px] text-ink-4">
            <span>
              Built by <span className="font-medium text-ink-2">Mohammad Hamdan</span>
            </span>
            <span className="text-ink-6">•</span>
            <a href="https://github.com/django-frog/ArchCraft" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:text-accent-hover hover:underline">
              GitHub <ExternalLink size={10} />
            </a>
            <span className="text-ink-6">•</span>
            <a href="https://www.linkedin.com/in/mohammad-hamdan-824963324/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:text-accent-hover hover:underline">
              LinkedIn <ExternalLink size={10} />
            </a>
          </footer>
        )}

        {!editorFocusMode && !readOnly && (
          <AdvisorDrawer
            isOpen={advisorOpen}
            onClose={() => setAdvisorOpen(false)}
            onOpenSecurityGroups={() => setSecurityGroupsOpen(true)}
          />
        )}
        <ConfirmHost />
        {!readOnly && securityGroupsOpen && <SecurityGroupModal onClose={() => setSecurityGroupsOpen(false)} />}
        {!readOnly && exportOpen && <ExportModal onClose={() => setExportOpen(false)} />}

        {!editorFocusMode && hashBanner && (
          <div
            className={`fixed left-1/2 z-[60] flex max-w-lg -translate-x-1/2 items-start gap-2 rounded-lg border px-3 py-2 text-[11px] shadow-xl backdrop-blur ${
              readOnly ? 'top-24' : 'top-3'
            } ${
              hashBanner.kind === 'success'
                ? 'border-success/40 bg-badge-success/90 text-badge-success-ink'
                : 'border-danger/40 bg-badge-danger/90 text-badge-danger-ink'
            }`}
            role="status"
          >
            {hashBanner.kind === 'success' ? (
              <CircleCheck size={14} className="mt-0.5 shrink-0 text-success" />
            ) : (
              <AlertOctagon size={14} className="mt-0.5 shrink-0 text-danger" />
            )}
            <span className="leading-relaxed">{hashBanner.message}</span>
            <button
              type="button"
              onClick={() => setHashBanner(null)}
              className="ml-1 shrink-0 rounded p-0.5 text-ink-4 hover:bg-surface-3/60 hover:text-ink"
              aria-label="Dismiss"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {editorFocusMode && (
          <button
            type="button"
            onClick={() => setFocusMode(false)}
            title="Exit Focus Mode (Esc)"
            className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full border border-line-strong/60 bg-surface-2/80 px-3 py-2 text-[11px] text-ink-3 shadow-xl backdrop-blur transition-all duration-300 hover:border-accent/60 hover:text-ink ${
              exitPillVisible ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
            }`}
          >
            <Minimize2 size={13} />
            Exit Focus Mode
            <kbd className="rounded border border-line-strong px-1 font-mono text-[9px]">Esc</kbd>
          </button>
        )}
      </div>
    </ReactFlowProvider>
  );
}
