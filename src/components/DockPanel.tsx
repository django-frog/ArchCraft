import { useState, type ReactNode } from 'react';
import { PinOff } from 'lucide-react';
import { useUiStore, type WorkspacePanel } from '../store/useUiStore';
import PanelModeControl from './PanelModeControl';

interface DockPanelProps {
  side: 'left' | 'right';
  panel: WorkspacePanel;
  label: string;
  widthClass: string;
  children: ReactNode;
}

/**
 * Hosts a side panel in one of three modes:
 * - pinned: part of the layout, with an unpin control at the top of the panel
 * - auto: collapsed to a handle, the panel pushes the canvas open on hover/drag
 * - hidden: collapsed to a handle with no hover reveal
 */
export default function DockPanel({ side, panel, label, widthClass, children }: DockPanelProps) {
  const mode = useUiStore((s) => s.panelModes[panel]);
  const setPanelMode = useUiStore((s) => s.setPanelMode);
  const [hovered, setHovered] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Keep the palette visible while a service is being dragged onto the canvas.
  const open = mode === 'pinned' || (mode === 'auto' && (hovered || dragging));

  return (
    <div
      className={`relative z-20 shrink-0 transition-[width] duration-300 ease-out ${
        open
          ? widthClass
          : `w-8 bg-surface ${side === 'left' ? 'border-r border-line' : 'border-l border-line'}`
      }`}
      onMouseEnter={() => {
        if (mode === 'auto' && !hovered) setHovered(true);
      }}
      // Also catches the case where the user switches to auto while the pointer
      // is already resting on the handle.
      onMouseMove={() => {
        if (mode === 'auto' && !hovered) setHovered(true);
      }}
      onMouseLeave={() => setHovered(false)}
      onDragStart={() => setDragging(true)}
      onDragEnd={() => setDragging(false)}
    >
      <div
        aria-hidden={!open}
        inert={!open}
        className={`absolute inset-y-0 ${side === 'left' ? 'left-0' : 'right-0'} ${widthClass} flex flex-col shadow-2xl transition-transform duration-300 ease-out ${
          open ? 'translate-x-0' : side === 'left' ? '-translate-x-full' : 'translate-x-full'
        } ${open ? 'pointer-events-auto' : 'pointer-events-none'}`}
      >
        {mode === 'pinned' && (
          <div className="flex h-8 shrink-0 items-center justify-between border-b border-line bg-surface-2/70 px-3">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-5">
              {label} · Pinned
            </span>
            <button
              type="button"
              onClick={() => {
                // Keep it revealed while the pointer is still over the panel.
                setHovered(true);
                setPanelMode(panel, 'auto');
              }}
              className="flex items-center gap-1.5 rounded-md border border-line-strong px-2 py-1 text-[10px] text-ink-2 transition-colors hover:border-accent/60 hover:bg-surface-3 hover:text-accent-hover"
              title={`Unpin ${label} and return to auto-hide`}
            >
              <PinOff size={12} /> Unpin
            </button>
          </div>
        )}
        <div className="flex min-h-0 flex-1">{children}</div>
      </div>

      {mode !== 'pinned' && (
        <div
          className={`absolute top-1/2 z-30 -translate-y-1/2 ${
            open
              ? side === 'left'
                ? 'right-0 translate-x-1/2'
                : 'left-0 -translate-x-1/2'
              : 'inset-x-0 flex justify-center'
          }`}
        >
          <PanelModeControl panel={panel} label={label} side={side} />
        </div>
      )}
    </div>
  );
}
