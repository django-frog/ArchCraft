import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Copy,
  CopyPlus,
  Info,
  MousePointer2,
  Scissors,
  SquareDashedMousePointer,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { useArchStore } from '../store/useArchStore';

type Tone = 'sky' | 'amber' | 'emerald' | 'rose' | 'violet' | 'slate';
type ActionKind = 'copy' | 'cut' | 'paste' | 'duplicate' | 'delete';

interface Feedback {
  id: number;
  icon: LucideIcon;
  title: string;
  detail: string;
  keys: string[];
  tone: Tone;
}

interface ActionMeta {
  icon: LucideIcon;
  verb: string;
  past: string;
  hint: string;
  emptyHint: string;
  keys: string[];
  tone: Tone;
}

const MOD_KEY =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

const ACTIONS: Record<ActionKind, ActionMeta> = {
  copy: { icon: Copy, verb: 'copy', past: 'Copied', hint: 'Clipboard ready', emptyHint: 'Shift + drag to select nodes first', keys: [MOD_KEY, 'C'], tone: 'sky' },
  cut: { icon: Scissors, verb: 'cut', past: 'Cut', hint: 'Ready to paste', emptyHint: 'Shift + drag to select nodes first', keys: [MOD_KEY, 'X'], tone: 'amber' },
  paste: { icon: ClipboardPaste, verb: 'paste', past: 'Pasted', hint: 'Added to canvas', emptyHint: 'Copy or cut items first', keys: [MOD_KEY, 'V'], tone: 'emerald' },
  duplicate: { icon: CopyPlus, verb: 'duplicate', past: 'Duplicated', hint: 'Copy created', emptyHint: 'Shift + drag to select nodes first', keys: [MOD_KEY, 'D'], tone: 'sky' },
  delete: { icon: Trash2, verb: 'delete', past: 'Deleted', hint: 'Removed from canvas', emptyHint: 'Shift + drag to select nodes first', keys: ['Del'], tone: 'rose' },
};

const TONES: Record<Tone, { panel: string; icon: string; key: string; glow: string }> = {
  sky: {
    panel: 'border-accent/40 bg-hud-sky/90',
    icon: 'text-accent-hover',
    key: 'border-accent/40 bg-accent/15 text-badge-info-ink',
    glow: 'var(--app-glow-sky)',
  },
  amber: {
    panel: 'border-warning/40 bg-hud-amber/90',
    icon: 'text-warning-ink',
    key: 'border-warning/40 bg-warning/15 text-badge-warning-ink',
    glow: 'var(--app-glow-amber)',
  },
  emerald: {
    panel: 'border-success/40 bg-hud-emerald/90',
    icon: 'text-success-ink',
    key: 'border-success/40 bg-success/15 text-badge-success-ink',
    glow: 'var(--app-glow-emerald)',
  },
  rose: {
    panel: 'border-danger/40 bg-hud-rose/90',
    icon: 'text-danger-ink',
    key: 'border-danger/40 bg-danger/15 text-badge-danger-ink',
    glow: 'var(--app-glow-rose)',
  },
  violet: {
    panel: 'border-violet/40 bg-hud-violet/90',
    icon: 'text-violet',
    key: 'border-violet/40 bg-violet/15 text-violet-ink',
    glow: 'var(--app-glow-violet)',
  },
  slate: {
    panel: 'border-line-strong/80 bg-hud-slate/90',
    icon: 'text-ink-4',
    key: 'border-line-strong/70 bg-surface-3/70 text-ink-3',
    glow: 'var(--app-glow-slate)',
  },
};

function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  return Boolean(
    element &&
      (element.tagName === 'INPUT' ||
        element.tagName === 'TEXTAREA' ||
        element.tagName === 'SELECT' ||
        element.isContentEditable)
  );
}

function hasOpenModal(): boolean {
  return Boolean(document.querySelector('[data-shortcut-scope="modal"]'));
}

/**
 * Screen-space shortcut feedback. It owns the global key listeners so the
 * visual language stays in sync with the actual operations performed by the
 * store. Pointer-events are disabled, so the HUD never blocks canvas input.
 */
export default function ShortcutHud() {
  const copySelected = useArchStore((state) => state.copySelected);
  const cutSelected = useArchStore((state) => state.cutSelected);
  const pasteClipboard = useArchStore((state) => state.pasteClipboard);
  const duplicateSelected = useArchStore((state) => state.duplicateSelected);
  const deleteSelected = useArchStore((state) => state.deleteSelected);
  const selectedCount = useArchStore(
    (state) =>
      state.nodes.reduce((total, node) => total + (node.selected ? 1 : 0), 0) +
      state.edges.reduce((total, edge) => total + (edge.selected ? 1 : 0), 0)
  );

  const [marqueeActive, setMarqueeActive] = useState(false);
  const [cursorOrigin, setCursorOrigin] = useState({ x: -200, y: -200 });
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const feedbackSeq = useRef(0);
  const pointerRef = useRef({ x: -200, y: -200 });
  const cursorRef = useRef<HTMLDivElement>(null);

  const showFeedback = useCallback((kind: ActionKind, count: number) => {
    const meta = ACTIONS[kind];
    const empty = count === 0;
    setFeedback({
      id: ++feedbackSeq.current,
      icon: empty ? Info : meta.icon,
      title: empty ? `Nothing to ${meta.verb}` : `${meta.past} ${count} ${count === 1 ? 'item' : 'items'}`,
      detail: empty ? meta.emptyHint : meta.hint,
      keys: empty && kind !== 'delete' ? ['Shift'] : meta.keys,
      tone: empty ? 'slate' : meta.tone,
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const typing = isTypingTarget(event.target);
      const modalOpen = hasOpenModal();

      if (event.key === 'Shift' && !typing && !modalOpen) setMarqueeActive(true);
      if (typing || modalOpen) return;

      if (event.ctrlKey || event.metaKey) {
        switch (event.key.toLowerCase()) {
          case 'c':
            event.preventDefault();
            showFeedback('copy', copySelected());
            return;
          case 'x':
            event.preventDefault();
            showFeedback('cut', cutSelected());
            return;
          case 'v':
            event.preventDefault();
            showFeedback('paste', pasteClipboard());
            return;
          case 'd':
            event.preventDefault();
            showFeedback('duplicate', duplicateSelected());
            return;
          default:
            return;
        }
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        showFeedback('delete', deleteSelected());
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Shift') setMarqueeActive(false);
    };
    const onBlur = () => setMarqueeActive(false);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [copySelected, cutSelected, pasteClipboard, duplicateSelected, deleteSelected, showFeedback]);

  // Track the pointer without re-rendering on every mouse move; the chip is
  // positioned imperatively while Shift is held.
  useEffect(() => {
    const onMove = (event: MouseEvent) => {
      pointerRef.current = { x: event.clientX, y: event.clientY };
      if (cursorRef.current) {
        cursorRef.current.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0)`;
      }
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMove);
  }, []);

  useEffect(() => {
    document.body.classList.toggle('shortcut-marquee', marqueeActive);
    if (marqueeActive) setCursorOrigin(pointerRef.current);
    return () => document.body.classList.remove('shortcut-marquee');
  }, [marqueeActive]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 1900);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const marqueeHint: Feedback = {
    id: -1,
    icon: SquareDashedMousePointer,
    title: 'Marquee mode',
    detail: 'Drag on the canvas to select',
    keys: ['Shift'],
    tone: 'violet',
  };
  const selectionHint: Feedback = {
    id: -2,
    icon: Copy,
    title: `${selectedCount} selected`,
    detail: 'Ready to copy / cut / paste',
    keys: [MOD_KEY, 'C'],
    tone: 'sky',
  };
  const hud = feedback ?? (marqueeActive ? marqueeHint : selectedCount > 1 ? selectionHint : null);
  const Icon = hud?.icon;
  const tone = TONES[hud?.tone ?? 'slate'];

  return (
    <>
      {marqueeActive && (
        <div
          ref={cursorRef}
          className="pointer-events-none fixed left-0 top-0 z-[70]"
          style={{ transform: `translate3d(${cursorOrigin.x}px, ${cursorOrigin.y}px, 0)` }}
        >
          <div
            className="flex -translate-x-1/2 translate-y-4 items-center gap-1.5 rounded-lg border border-violet/50 bg-hud-violet/90 px-2 py-1 text-[10px] font-medium text-violet-ink backdrop-blur-md"
            style={{ boxShadow: 'var(--app-glow-marquee)' }}
          >
            <MousePointer2 size={12} className="text-violet" />
            <kbd className="rounded border border-violet/50 bg-violet/20 px-1 font-mono text-[9px]">Shift</kbd>
            <span>marquee</span>
            <span className="h-3 w-px bg-violet/30" />
            <span className="text-violet/80">drag to select</span>
          </div>
        </div>
      )}

      {hud && Icon && (
        <div className="pointer-events-none fixed bottom-12 left-1/2 z-[70] -translate-x-1/2" aria-live="polite">
          <div
            key={hud.id}
            role="status"
            className={`shortcut-pop flex items-center gap-2 rounded-full border px-3 py-1.5 text-[10px] text-ink backdrop-blur-xl ${tone.panel}`}
            style={{ boxShadow: tone.glow }}
          >
            <Icon size={13} className={tone.icon} />
            <span className="font-medium">{hud.title}</span>
            <span className="text-ink-4">{hud.detail}</span>
            <span className="ml-0.5 flex items-center gap-1">
              {hud.keys.map((key) => (
                <kbd
                  key={key}
                  className={`rounded border px-1.5 py-0.5 font-mono text-[9px] leading-none ${tone.key}`}
                >
                  {key}
                </kbd>
              ))}
            </span>
          </div>
        </div>
      )}
    </>
  );
}
