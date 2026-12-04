import { memo, useCallback, useRef } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  Position,
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  useInternalNode,
  useReactFlow,
  type EdgeProps,
  type InternalNode,
} from '@xyflow/react';
import { ArrowLeftRight, Spline, Trash2, Waypoints } from 'lucide-react';
import { useReadOnly } from '../../context/ReadOnlyContext';
import { useArchStore, type AppEdge } from '../../store/useArchStore';
import type { EdgePathStyle } from '../../types/architecture';

interface Anchor {
  x: number;
  y: number;
  position: Position;
}

function rectOf(node: InternalNode) {
  const w = node.measured?.width ?? 196;
  const h = node.measured?.height ?? 96;
  const { x, y } = node.internals.positionAbsolute;
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
}

/** Floating anchors: each end sits on the side of its node that faces the other node. */
function floatingAnchors(source: InternalNode, target: InternalNode): [Anchor, Anchor] {
  const s = rectOf(source);
  const t = rectOf(target);
  const dx = t.cx - s.cx;
  const dy = t.cy - s.cy;
  // Compare in "node units" so wide nodes prefer horizontal links and tall ones vertical.
  const horizontal = Math.abs(dx) / (s.w / 2 + t.w / 2) >= Math.abs(dy) / (s.h / 2 + t.h / 2);
  if (horizontal) {
    const right = dx >= 0;
    return [
      { x: right ? s.x + s.w : s.x, y: s.cy, position: right ? Position.Right : Position.Left },
      { x: right ? t.x : t.x + t.w, y: t.cy, position: right ? Position.Left : Position.Right },
    ];
  }
  const down = dy >= 0;
  return [
    { x: s.cx, y: down ? s.y + s.h : s.y, position: down ? Position.Bottom : Position.Top },
    { x: t.cx, y: down ? t.y : t.y + t.h, position: down ? Position.Top : Position.Bottom },
  ];
}

const STYLE_ORDER: EdgePathStyle[] = ['smooth', 'curved', 'straight'];
const STYLE_LABEL: Record<EdgePathStyle, string> = { smooth: 'Right-angle', curved: 'Curved', straight: 'Straight' };

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function DynamicEdge({ id, source, target, data, selected, markerEnd, interactionWidth }: EdgeProps<AppEdge>) {
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);
  const readOnly = useReadOnly();
  const { screenToFlowPosition } = useReactFlow();
  const dragging = useRef(false);

  const updateEdgeData = useArchStore((s) => s.updateEdgeData);
  const reverseEdge = useArchStore((s) => s.reverseEdge);
  const deleteEdge = useArchStore((s) => s.deleteEdge);

  const style: EdgePathStyle = data?.pathStyle ?? 'smooth';
  const bend = typeof data?.bend === 'number' ? data.bend : 0.5;

  const anchors = sourceNode && targetNode ? floatingAnchors(sourceNode, targetNode) : null;

  const geometry = (() => {
    if (!anchors) return null;
    const [a, b] = anchors;
    if (style === 'straight') {
      const [path, lx, ly] = getStraightPath({ sourceX: a.x, sourceY: a.y, targetX: b.x, targetY: b.y });
      return { path, lx, ly };
    }
    if (style === 'curved') {
      const [path, lx, ly] = getBezierPath({
        sourceX: a.x, sourceY: a.y, sourcePosition: a.position,
        targetX: b.x, targetY: b.y, targetPosition: b.position,
      });
      return { path, lx, ly };
    }
    const [path, lx, ly] = getSmoothStepPath({
      sourceX: a.x, sourceY: a.y, sourcePosition: a.position,
      targetX: b.x, targetY: b.y, targetPosition: b.position,
      borderRadius: 10, offset: 24, stepPosition: bend,
    });
    return { path, lx, ly };
  })();

  const onBendPointerDown = useCallback(
    (event: React.PointerEvent) => {
      if (readOnly || !anchors || style !== 'smooth') return;
      event.stopPropagation();
      event.preventDefault();
      const el = event.currentTarget as HTMLElement;
      el.setPointerCapture(event.pointerId);
      dragging.current = true;
      const [a, b] = anchors;
      const horizontal = a.position === Position.Left || a.position === Position.Right;
      const move = (e: PointerEvent) => {
        if (!dragging.current) return;
        const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
        const span = horizontal ? b.x - a.x : b.y - a.y;
        if (Math.abs(span) < 1) return;
        const ratio = horizontal ? (p.x - a.x) / span : (p.y - a.y) / span;
        updateEdgeData(id, { bend: Math.round(clamp(ratio, 0.05, 0.95) * 100) / 100 });
      };
      const up = () => {
        dragging.current = false;
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
    },
    [anchors, id, readOnly, screenToFlowPosition, style, updateEdgeData]
  );

  if (!geometry) return null;

  const label = data?.label;
  const cycleStyle = () => {
    const next = STYLE_ORDER[(STYLE_ORDER.indexOf(style) + 1) % STYLE_ORDER.length];
    updateEdgeData(id, { pathStyle: next, bend: 0.5 });
  };

  return (
    <>
      <BaseEdge
        id={id}
        path={geometry.path}
        markerEnd={markerEnd}
        interactionWidth={interactionWidth ?? 28}
        style={{
          stroke: selected ? 'var(--color-accent)' : undefined,
          strokeWidth: selected ? 2.5 : 1.75,
        }}
      />
      <EdgeLabelRenderer>
        <div
          className="nodrag nopan pointer-events-none absolute z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1"
          style={{ left: geometry.lx, top: geometry.ly }}
        >
          {label && (
            <span
              className={`max-w-[160px] truncate rounded-md border px-1.5 py-0.5 text-[9px] font-medium shadow-sm ${
                selected ? 'border-accent bg-surface text-accent' : 'border-line-strong/70 bg-surface/90 text-ink-4'
              }`}
              title={label}
            >
              {label}
            </span>
          )}
          {selected && !readOnly && (
            <div className="pointer-events-auto flex items-center gap-0.5 rounded-lg border border-line-strong bg-surface p-0.5 shadow-lg">
              {style === 'smooth' && (
                <button
                  type="button"
                  onPointerDown={onBendPointerDown}
                  onDoubleClick={() => updateEdgeData(id, { bend: 0.5 })}
                  title="Drag to move the bend (double-click to centre)"
                  aria-label="Move bend"
                  className="flex h-6 w-6 cursor-grab items-center justify-center rounded text-ink-3 hover:bg-surface-3 hover:text-accent active:cursor-grabbing"
                >
                  <Waypoints size={13} />
                </button>
              )}
              <button
                type="button"
                onClick={cycleStyle}
                title={`Line style: ${STYLE_LABEL[style]} (click to change)`}
                aria-label="Change line style"
                className="flex h-6 w-6 items-center justify-center rounded text-ink-3 hover:bg-surface-3 hover:text-accent"
              >
                <Spline size={13} />
              </button>
              <button
                type="button"
                onClick={() => reverseEdge(id)}
                title="Reverse direction"
                aria-label="Reverse direction"
                className="flex h-6 w-6 items-center justify-center rounded text-ink-3 hover:bg-surface-3 hover:text-accent"
              >
                <ArrowLeftRight size={13} />
              </button>
              <button
                type="button"
                onClick={() => deleteEdge(id)}
                title="Delete connection"
                aria-label="Delete connection"
                className="flex h-6 w-6 items-center justify-center rounded text-danger hover:bg-danger/10"
              >
                <Trash2 size={13} />
              </button>
            </div>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

export default memo(DynamicEdge);
