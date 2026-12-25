import { ARCH_SESSION_STORAGE_KEY, BLANK_PROJECT_NAME } from '../store/useArchStore';

export interface OnboardingBootContext {
  dismissed: boolean;
  location: { hash: string; search: string };
  readSessionState: () => unknown;
}

/** Deep links load their own architecture and must never be intercepted by onboarding. */
export function isDeepLink(location: { hash: string; search: string }): boolean {
  if (location.hash.startsWith('#arch=')) return true;
  const params = new URLSearchParams(location.search);
  return params.has('example') || params.has('challenge');
}

/** A persisted session with real canvas work (or a saved camera) counts as returning state. */
export function hasSavedCanvasState(state: unknown): boolean {
  if (!state || typeof state !== 'object') return false;
  const saved = state as Record<string, unknown>;
  return (
    (Array.isArray(saved.nodes) && saved.nodes.length > 0) ||
    (Array.isArray(saved.edges) && saved.edges.length > 0) ||
    saved.viewport != null ||
    saved.selectedNodeId != null ||
    saved.selectedEdgeId != null ||
    (typeof saved.projectName === 'string' && saved.projectName !== BLANK_PROJECT_NAME)
  );
}

export function readArchSessionState(): unknown {
  try {
    const raw = window.sessionStorage.getItem(ARCH_SESSION_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as { state?: unknown })?.state : undefined;
  } catch {
    return undefined;
  }
}

export function shouldShowOnboardingOnBoot({
  dismissed,
  location,
  readSessionState,
}: OnboardingBootContext): boolean {
  if (dismissed) return false;
  if (isDeepLink(location)) return false;
  return !hasSavedCanvasState(readSessionState());
}
