import { memo, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { BaseEdge, EdgeLabelRenderer, useInternalNode, useReactFlow, type EdgeProps, type InternalNode } from '@xyflow/react';
import { ArrowLeftRight, Spline, Trash2 } from 'lucide-react';
import { useReadOnly } from '../../context/ReadOnlyContext';
import { useArchStore, type AppEdge } from '../../store/useArchStore';
import type { EdgePathStyle } from '../../types/architecture';
import {
  anchorOn,
  autoSides,
  clamp,
  cubicCurve,
  cubicPath,
  cubicPoint,
  labelSpot,
  nearestSide,
  orthRoute,
  pointAlong,
  polylinePath,
  type Anchor,
  type Pt,
  type Rect,
} from '../../utils/edgeRouting';

const rectOf = (node: InternalNode): Rect => ({
  x: node.internals.positionAbsolute.x,
  y: node.internals.positionAbsolute.y,
  w: node.measured?.width ?? 196,
  h: node.measured?.height ?? 96,
});

const DASH = { solid: undefined, dashed: '8 5', dotted: '1 6' } as const;
const STYLE_ORDER: EdgePathStyle[] = ['smooth', 'step', 'curved', 'straight'];
const STYLE_NAME: Record<EdgePathStyle, string> = { smooth: 'Rounded', step: 'Right-angle', curved: 'Curved', straight: 'Straight' };
const DEFAULT_STROKE = 'var(--xy-edge-stroke, var(--xy-edge-stroke-default))';

/** Layer above containers and service cards so every edge stays visible and clickable. */
const Z_LABEL = 400;
const LABEL_LIFT = 15;
const LABEL_MAX_REACH = 180;
const Z_CONTROLS = 1100;

function DynamicEdge({ id, source, target, data, selected }: EdgeProps<AppEdge>) {
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);
  const readOnly = useReadOnly();
  const { screenToFlowPosition, getInternalNode } = useReactFlow();

  const updateEdgeData = useArchStore((s) => s.updateEdgeData);
  const reverseEdge = useArchStore((s) => s.reverseEdge);
  const deleteEdge = useArchStore((s) => s.deleteEdge);
  const reattachEdge = useArchStore((s) => s.reattachEdge);
  const selectEdge = useArchStore((s) => s.selectEdge);
  // Several edges between the same two nodes fan out instead of overlapping.
  const lane = useArchStore((s) => {
    const group = s.edges.filter((e) => (e.source === source && e.target === target) || (e.source === target && e.target === source));
    return group.length < 2 ? '' : `${group.findIndex((e) => e.id === id)}/${group.length}`;
  });

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const style: EdgePathStyle = data?.pathStyle ?? 'smooth';
  const lineStyle = data?.lineStyle ?? 'solid';
  const width = data?.width ?? 1.75;
  const arrow = data?.arrow ?? 'end';
  const stroke = selected ? 'var(--color-accent)' : (data?.color ?? DEFAULT_STROKE);
  const markerId = `arrow-${id.replace(/[^A-Za-z0-9_-]/g, '_')}`;

  if (!sourceNode || !targetNode) return null;

  const rs = rectOf(sourceNode);
  const rt = rectOf(targetNode);
  const [autoA, autoB] = autoSides(rs, rt);
  const [laneIndex, laneCount] = lane ? lane.split('/').map(Number) : [0, 1];
  const laneOffset = laneCount > 1 ? (laneIndex + 1) / (laneCount + 1) : 0.5;
  const a: Anchor = anchorOn(rs, data?.sourceSide ?? autoA, data?.sourceOffset ?? (data?.sourceSide ? 0.5 : laneOffset));
  const b: Anchor = anchorOn(rt, data?.targetSide ?? autoB, data?.targetOffset ?? (data?.targetSide ? 0.5 : laneOffset));

  let path: string;
  let spot: Pt;
  let bendHandle: ReturnType<typeof orthRoute>['bend'];
  let sample: (t: number) => Pt;
  if (style === 'curved') {
    const curve = cubicCurve(a, b, data?.curvature ?? 0.5);
    path = cubicPath(curve);
    sample = (t) => cubicPoint(curve, t);
    spot = sample(data?.labelPos ?? 0.5);
  } else if (style === 'straight') {
    path = `M ${a.x} ${a.y} L ${b.x} ${b.y}`;
    sample = (t) => pointAlong([a, b], t);
    spot = sample(data?.labelPos ?? 0.5);
  } else {
    const route = orthRoute(a, b, data?.bend ?? 0.5, data?.stub ?? 24);
    path = polylinePath(route.points, style === 'smooth' ? 10 : 0);
    sample = (t) => pointAlong(route.points, t);
    spot = labelSpot(route.points, data?.labelPos);
    bendHandle = route.bend;
  }
  // The label sits centred on its spot plus an offset; by default just above the line.
  const labelDx = data?.labelDx ?? 0;
  const labelDy = data?.labelDy ?? -LABEL_LIFT;
  const labelAt = { x: spot.x + labelDx, y: spot.y + labelDy };

  const label = data?.label?.trim();
  const canEdit = !readOnly;
  const showControls = !!selected && canEdit;

  const commitLabel = () => {
    setEditing(false);
    if (draft.trim() !== (data?.label ?? '')) updateEdgeData(id, { label: draft.trim() });
  };

  const onBendDown = (event: ReactPointerEvent) => {
    if (!bendHandle) return;
    event.stopPropagation();
    event.preventDefault();
    const el = event.currentTarget as HTMLElement;
    el.setPointerCapture(event.pointerId);
    const { axis, from, to } = bendHandle;
    const move = (e: PointerEvent) => {
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const span = to - from;
      if (Math.abs(span) < 1) return;
      const ratio = ((axis === 'x' ? p.x : p.y) - from) / span;
      updateEdgeData(id, { bend: Math.round(clamp(ratio, 0.05, 0.95) * 100) / 100 });
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };

  /** Drag an end: slide it around its own node, or drop it on another service to reconnect. */
  const onEndDown = (end: 'source' | 'target') => (event: ReactPointerEvent) => {
    event.stopPropagation();
    event.preventDefault();
    const el = event.currentTarget as HTMLElement;
    el.setPointerCapture(event.pointerId);
    const ownId = end === 'source' ? source : target;
    const otherId = end === 'source' ? target : source;
    let hover: string | null = null;
    const clearHover = () =>
      document.querySelectorAll('.edge-reconnect-target').forEach((n) => n.classList.remove('edge-reconnect-target'));

    const move = (e: PointerEvent) => {
      const nodeEl = document
        .elementsFromPoint(e.clientX, e.clientY)
        .map((x) => x.closest?.('.react-flow__node-serviceNode'))
        .find(Boolean) as HTMLElement | undefined;
      const hoveredId = nodeEl?.getAttribute('data-id') ?? null;
      clearHover();
      hover = null;
      if (hoveredId && hoveredId !== ownId) {
        if (hoveredId !== otherId) {
          hover = hoveredId;
          nodeEl?.classList.add('edge-reconnect-target');
        }
        return;
      }
      const own = getInternalNode(ownId);
      if (!own) return;
      const { side, offset } = nearestSide(rectOf(own), screenToFlowPosition({ x: e.clientX, y: e.clientY }));
      const rounded = Math.round(offset * 100) / 100;
      updateEdgeData(id, end === 'source' ? { sourceSide: side, sourceOffset: rounded } : { targetSide: side, targetOffset: rounded });
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      clearHover();
      if (hover) reattachEdge(id, end, hover);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };

  /** Drag the label anywhere near the edge; it remembers where along the line and how far off it sits. */
  const labelDragged = useRef(false);
  const onLabelDown = (event: ReactPointerEvent) => {
    if (!canEdit || editing) return;
    const el = event.currentTarget as HTMLElement;
    el.setPointerCapture(event.pointerId);
    labelDragged.current = false;
    const startX = event.clientX;
    const startY = event.clientY;
    const move = (e: PointerEvent) => {
      if (!labelDragged.current && Math.hypot(e.clientX - startX, e.clientY - startY) < 4) return;
      labelDragged.current = true;
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      let bestT = 0.5;
      let bestD = Infinity;
      for (let i = 0; i <= 80; i += 1) {
        const q = sample(i / 80);
        const d = Math.hypot(p.x - q.x, p.y - q.y);
        if (d < bestD) {
          bestD = d;
          bestT = i / 80;
        }
      }
      const base = sample(bestT);
      let dx = p.x - base.x;
      let dy = p.y - base.y;
      const reach = Math.hypot(dx, dy);
      if (reach > LABEL_MAX_REACH) {
        dx = (dx / reach) * LABEL_MAX_REACH;
        dy = (dy / reach) * LABEL_MAX_REACH;
      }
      // Close to the default spot just above the line: snap back to it.
      if (Math.abs(dx) < 6 && Math.abs(dy + LABEL_LIFT) < 6) {
        updateEdgeData(id, { labelPos: Math.round(bestT * 100) / 100, labelDx: undefined, labelDy: undefined });
        return;
      }
      updateEdgeData(id, { labelPos: Math.round(bestT * 100) / 100, labelDx: Math.round(dx), labelDy: Math.round(dy) });
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };

  const cycleStyle = () => updateEdgeData(id, { pathStyle: STYLE_ORDER[(STYLE_ORDER.indexOf(style) + 1) % STYLE_ORDER.length], bend: undefined });

  const dot = 'absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-canvas bg-accent shadow-md';

  return (
    <>
      <defs>
        <marker id={markerId} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" markerUnits="strokeWidth" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" style={{ fill: stroke }} />
        </marker>
      </defs>
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={22}
        markerEnd={arrow === 'end' || arrow === 'both' ? `url(#${markerId})` : undefined}
        markerStart={arrow === 'start' || arrow === 'both' ? `url(#${markerId})` : undefined}
        style={{
          stroke,
          strokeWidth: selected ? width + 0.75 : width,
          strokeDasharray: DASH[lineStyle],
          strokeLinecap: lineStyle === 'dotted' ? 'round' : undefined,
        }}
      />
      <EdgeLabelRenderer>
        {(label || editing) && (
          <div
            className="nodrag nopan pointer-events-auto absolute"
            style={{ left: labelAt.x, top: labelAt.y, transform: 'translate(-50%, -50%)', zIndex: Z_LABEL }}
          >
            {editing ? (
              <input
                ref={inputRef}
                value={draft}
                autoFocus
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commitLabel}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') commitLabel();
                  if (e.key === 'Escape') setEditing(false);
                }}
                className="w-40 rounded-md border border-accent bg-surface px-1.5 py-0.5 text-center text-[10px] text-ink outline-none"
              />
            ) : (
              <button
                type="button"
                onPointerDown={onLabelDown}
                onClick={() => {
                  if (!labelDragged.current) selectEdge(id);
                }}
                onDoubleClick={() => {
                  if (!canEdit) return;
                  setDraft(data?.label ?? '');
                  setEditing(true);
                }}
                title={canEdit ? `${label} — drag to move, double-click to edit` : label}
                className={`max-w-[180px] touch-none select-none ${canEdit ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'} truncate rounded-md border px-1.5 py-0.5 text-[10px] font-medium leading-tight shadow-sm ${
                  selected ? 'border-accent bg-surface text-accent' : 'border-line-strong/70 bg-surface/95 text-ink-3 hover:border-accent/60 hover:text-ink'
                }`}
              >
                {label}
              </button>
            )}
          </div>
        )}

        {showControls && (
          <>
            {!label && !editing && (
              <button
                type="button"
                onClick={() => {
                  setDraft('');
                  setEditing(true);
                }}
                className="nodrag nopan pointer-events-auto absolute rounded-md border border-dashed border-accent/60 bg-surface px-1.5 py-0.5 text-[10px] text-accent hover:bg-surface-3"
                style={{ left: labelAt.x, top: labelAt.y, transform: 'translate(-50%, -50%)', zIndex: Z_CONTROLS }}
              >
                + label
              </button>
            )}
            <div className={`nodrag nopan pointer-events-auto ${dot} cursor-grab`} style={{ left: a.x, top: a.y, zIndex: Z_CONTROLS }} onPointerDown={onEndDown('source')} title="Drag to move this end (drop on another service to reconnect)" />
            <div className={`nodrag nopan pointer-events-auto ${dot} cursor-grab`} style={{ left: b.x, top: b.y, zIndex: Z_CONTROLS }} onPointerDown={onEndDown('target')} title="Drag to move this end (drop on another service to reconnect)" />
            {bendHandle && style !== 'curved' && style !== 'straight' && (
              <div
                className="nodrag nopan pointer-events-auto absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 cursor-move rounded-sm border-2 border-canvas bg-surface-3 shadow-md ring-1 ring-accent"
                style={{ left: bendHandle.x, top: bendHandle.y, zIndex: Z_CONTROLS }}
                onPointerDown={onBendDown}
                onDoubleClick={() => updateEdgeData(id, { bend: undefined })}
                title="Drag to move the bend (double-click to centre)"
              />
            )}
            <div
              className="nodrag nopan pointer-events-auto absolute flex items-center gap-0.5 rounded-lg border border-line-strong bg-surface p-0.5 shadow-lg"
              style={{ left: spot.x, top: spot.y, transform: 'translate(-50%, 12px)', zIndex: Z_CONTROLS }}
            >
              <button type="button" onClick={cycleStyle} title={`Line type: ${STYLE_NAME[style]} (click for next)`} aria-label="Change line type" className="flex h-6 w-6 items-center justify-center rounded text-ink-3 hover:bg-surface-3 hover:text-accent">
                <Spline size={13} />
              </button>
              <button type="button" onClick={() => reverseEdge(id)} title="Reverse direction" aria-label="Reverse direction" className="flex h-6 w-6 items-center justify-center rounded text-ink-3 hover:bg-surface-3 hover:text-accent">
                <ArrowLeftRight size={13} />
              </button>
              <button type="button" onClick={() => deleteEdge(id)} title="Delete connection" aria-label="Delete connection" className="flex h-6 w-6 items-center justify-center rounded text-danger hover:bg-danger/10">
                <Trash2 size={13} />
              </button>
            </div>
          </>
        )}
      </EdgeLabelRenderer>
    </>
  );
}

export default memo(DynamicEdge);

