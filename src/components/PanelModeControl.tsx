import { useEffect, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  PanelLeft,
  PanelRight,
  Pin,
  type LucideIcon,
} from 'lucide-react';
import { useUiStore, type PanelMode, type WorkspacePanel } from '../store/useUiStore';

interface PanelModeControlProps {
  panel: WorkspacePanel;
  label: string;
  side?: 'left' | 'right';
}

const MODE_OPTIONS: { mode: PanelMode; label: string; hint: string; icon: LucideIcon }[] = [
  { mode: 'pinned', label: 'Pinned', hint: 'Always visible', icon: Pin },
  { mode: 'auto', label: 'Auto-hide', hint: 'Appears on hover', icon: Eye },
  { mode: 'hidden', label: 'Hidden', hint: 'Only this handle stays visible', icon: EyeOff },
];

export default function PanelModeControl({ panel, label, side = 'left' }: PanelModeControlProps) {
  const mode = useUiStore((s) => s.panelModes[panel]);
  const setPanelMode = useUiStore((s) => s.setPanelMode);
  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;

    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    // Escape should close just this menu, not also leave Focus Mode.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setMenuOpen(false);
    };

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [menuOpen]);

  const current = MODE_OPTIONS.find((option) => option.mode === mode) ?? MODE_OPTIONS[1];
  const PanelIcon =
    mode === 'pinned' ? Pin : mode === 'hidden' ? EyeOff : side === 'right' ? PanelRight : PanelLeft;

  const menuPosition = side === 'left' ? 'left-full top-0 ml-2' : 'right-full top-0 mr-2';

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setMenuOpen((open) => !open)}
        aria-label={`${label} visibility: ${current.label}. Click to change`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title={`${label}: ${current.label} — click to change`}
        className={`flex h-7 w-7 items-center justify-center rounded-md border border-line-strong/80 bg-surface-2/90 text-ink-4 shadow-lg backdrop-blur transition-colors hover:border-accent/60 hover:text-accent-hover ${
          menuOpen ? 'border-accent/60 text-accent-hover' : ''
        }`}
      >
        <PanelIcon size={14} />
      </button>

      {menuOpen && (
        <div
          role="menu"
          aria-label={`${label} visibility`}
          className={`absolute z-50 w-60 rounded-xl border border-line-strong bg-surface-2/95 p-1.5 text-ink-2 shadow-2xl backdrop-blur ${menuPosition}`}
        >
          <div className="px-2 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-ink-5">
            {label} visibility
          </div>

          {MODE_OPTIONS.map((option) => {
            const OptionIcon = option.icon;
            const selected = option.mode === mode;
            return (
              <button
                key={option.mode}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => {
                  setPanelMode(panel, option.mode);
                  setMenuOpen(false);
                }}
                className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-3 ${
                  selected ? 'bg-surface-3/70' : ''
                }`}
              >
                <OptionIcon size={13} className={`mt-0.5 shrink-0 ${selected ? 'text-accent' : 'text-ink-5'}`} />
                <span className="leading-tight">
                  <span className={`block text-[11px] font-medium ${selected ? 'text-accent-hover' : 'text-ink-2'}`}>
                    {option.label}
                  </span>
                  <span className="block text-[9px] text-ink-5">{option.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
