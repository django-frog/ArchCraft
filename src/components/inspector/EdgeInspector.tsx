import { Activity, ArrowLeftRight, RotateCcw, Trash2 } from 'lucide-react';
import { useArchStore } from '../../store/useArchStore';
import type { AppEdge, AppNode } from '../../store/useArchStore';
import type { AwsEdgeData, EdgeArrow, EdgeLineStyle, EdgePathStyle, EdgeRelationship, EdgeSide } from '../../types/architecture';

const EDGE_PROTOCOLS = ['HTTPS', 'HTTP', 'TCP', 'UDP', 'S3 API', 'SQS', 'EVENT'];

const EDGE_RELATIONSHIPS: { value: EdgeRelationship; label: string }[] = [
  { value: 'traffic', label: 'Network traffic' },
  { value: 'invoke', label: 'Synchronous invocation' },
  { value: 'publish', label: 'SNS publish' },
  { value: 'subscribe', label: 'SNS subscription' },
  { value: 'consume', label: 'Queue consume / poll' },
  { value: 'redrive', label: 'Redrive to DLQ' },
];

const RELATIONSHIP_LABELS: Record<EdgeRelationship, string> = {
  traffic: 'Traffic',
  invoke: 'Synchronous call',
  publish: 'Publish event',
  subscribe: 'SNS subscription',
  consume: 'Poll messages',
  redrive: 'Redrive policy',
};

const PATH_STYLES: { value: EdgePathStyle; label: string }[] = [
  { value: 'smooth', label: 'Rounded' },
  { value: 'step', label: 'Right-angle' },
  { value: 'curved', label: 'Curved' },
  { value: 'straight', label: 'Straight' },
];
const LINE_STYLES: { value: EdgeLineStyle; label: string }[] = [
  { value: 'solid', label: 'Solid' },
  { value: 'dashed', label: 'Dashed' },
  { value: 'dotted', label: 'Dotted' },
];
const ARROWS: { value: EdgeArrow; label: string }[] = [
  { value: 'end', label: '→' },
  { value: 'start', label: '←' },
  { value: 'both', label: '↔' },
  { value: 'none', label: '—' },
];
const SIDES: { value: EdgeSide | 'auto'; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'top', label: 'Top' },
  { value: 'right', label: 'Right' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'left', label: 'Left' },
];
const COLORS = [
  { value: undefined, label: 'Default', swatch: 'var(--xy-edge-stroke-default)' },
  { value: '#38bdf8', label: 'Sky', swatch: '#38bdf8' },
  { value: '#22c55e', label: 'Green', swatch: '#22c55e' },
  { value: '#f59e0b', label: 'Amber', swatch: '#f59e0b' },
  { value: '#ef4444', label: 'Red', swatch: '#ef4444' },
  { value: '#a78bfa', label: 'Violet', swatch: '#a78bfa' },
  { value: '#f472b6', label: 'Pink', swatch: '#f472b6' },
];

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex overflow-hidden rounded-md border border-line-strong">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`flex-1 px-2 py-1.5 text-[11px] transition-colors ${
            value === o.value ? 'bg-accent-strong text-white' : 'bg-surface-2 text-ink-3 hover:bg-surface-3'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Slider({ label, value, min, max, step, unit, onChange }: { label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="mb-1 flex items-center justify-between text-[10px] text-ink-5">
        {label}
        <span className="font-mono text-ink-3">{Number.isInteger(step) ? value : value.toFixed(2)}{unit}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-accent" />
    </label>
  );
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="space-y-3 rounded-lg border border-line bg-surface-2/40 p-3">
    <h4 className="text-[10px] font-semibold uppercase tracking-wide text-ink-4">{title}</h4>
    {children}
  </section>
);

const fieldClass =
  'w-full rounded-md border border-line-strong bg-surface-2 px-2 py-1.5 text-xs text-ink outline-none focus:border-accent';

interface EdgeInspectorProps {
  edge: AppEdge;
  nodes: AppNode[];
  onUpdate: (edgeId: string, dataPatch: Partial<AwsEdgeData>) => void;
  onUpdateMeta: (edgeId: string, metaPatch: Partial<Pick<AppEdge, 'animated' | 'type'>>) => void;
}

export default function EdgeInspector({ edge, nodes, onUpdate, onUpdateMeta }: EdgeInspectorProps) {
  const reverseEdge = useArchStore((st) => st.reverseEdge);
  const deleteEdge = useArchStore((st) => st.deleteEdge);
  const resetEdgeRouting = useArchStore((st) => st.resetEdgeRouting);
  const protocol = edge.data?.protocol || 'TCP';
  const port = edge.data?.port || '';
  const autoLabel = `${protocol} :${port}`;
  // A custom label is a non-empty value that no longer matches the generated one.
  const hasCustomLabel = !!edge.data?.label && edge.data.label !== autoLabel;

  const updateProtocol = (nextProtocol: string) =>
    onUpdate(edge.id, {
      protocol: nextProtocol,
      ...(hasCustomLabel ? {} : { label: `${nextProtocol} :${port}` }),
    });

  const updatePort = (nextPort: string) =>
    onUpdate(edge.id, {
      port: nextPort,
      ...(hasCustomLabel ? {} : { label: `${protocol} :${nextPort}` }),
    });

  const updateRelationship = (nextRelationship: EdgeRelationship) =>
    onUpdate(edge.id, {
      relationship: nextRelationship,
      ...(hasCustomLabel ? {} : { label: RELATIONSHIP_LABELS[nextRelationship] }),
    });

  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
      <div className="rounded-lg border border-line bg-surface-2/40 p-3 text-[11px] text-ink-4">
        <div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wide text-ink-4">
          <Activity size={12} /> Connection
        </div>
        {nodes.find((candidate) => candidate.id === edge.source)?.data.label || edge.source}
        <span className="mx-2 text-accent">→</span>
        {nodes.find((candidate) => candidate.id === edge.target)?.data.label || edge.target}
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => reverseEdge(edge.id)} className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-line-strong bg-surface-2 px-2 py-1.5 text-[11px] text-ink-3 hover:bg-surface-3">
            <ArrowLeftRight size={12} /> Reverse
          </button>
          <button type="button" onClick={() => deleteEdge(edge.id)} className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-danger/30 px-2 py-1.5 text-[11px] text-danger hover:bg-danger/10">
            <Trash2 size={12} /> Delete
          </button>
        </div>
      </div>

      <Section title="Line type">
        <Segmented value={edge.data?.pathStyle ?? 'smooth'} options={PATH_STYLES} onChange={(pathStyle) => onUpdate(edge.id, { pathStyle, bend: undefined })} />
        <Segmented value={edge.data?.lineStyle ?? 'solid'} options={LINE_STYLES} onChange={(lineStyle) => onUpdate(edge.id, { lineStyle })} />
        <div className="grid grid-cols-[1fr_auto] items-end gap-3">
          <Slider label="Thickness" value={edge.data?.width ?? 1.75} min={1} max={5} step={0.25} unit="px" onChange={(width) => onUpdate(edge.id, { width })} />
          <div>
            <span className="mb-1 block text-[10px] text-ink-5">Arrow</span>
            <Segmented value={edge.data?.arrow ?? 'end'} options={ARROWS} onChange={(arrow) => onUpdate(edge.id, { arrow })} />
          </div>
        </div>
        <div>
          <span className="mb-1 block text-[10px] text-ink-5">Colour</span>
          <div className="flex gap-1.5">
            {COLORS.map((c) => (
              <button
                key={c.label}
                type="button"
                title={c.label}
                aria-label={c.label}
                onClick={() => onUpdate(edge.id, { color: c.value })}
                className={`h-6 w-6 rounded-full border-2 ${edge.data?.color === c.value ? 'border-ink' : 'border-line-strong'}`}
                style={{ background: c.swatch }}
              />
            ))}
          </div>
        </div>
      </Section>

      <Section title="Connection points & length">
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-[10px] text-ink-5">Leaves source from</span>
            <select className={fieldClass} value={edge.data?.sourceSide ?? 'auto'} onChange={(e) => onUpdate(edge.id, e.target.value === 'auto' ? { sourceSide: undefined, sourceOffset: undefined } : { sourceSide: e.target.value as EdgeSide })}>
              {SIDES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[10px] text-ink-5">Enters target at</span>
            <select className={fieldClass} value={edge.data?.targetSide ?? 'auto'} onChange={(e) => onUpdate(edge.id, e.target.value === 'auto' ? { targetSide: undefined, targetOffset: undefined } : { targetSide: e.target.value as EdgeSide })}>
              {SIDES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
        </div>
        {edge.data?.sourceSide && <Slider label="Source position along side" value={edge.data.sourceOffset ?? 0.5} min={0.1} max={0.9} step={0.05} onChange={(sourceOffset) => onUpdate(edge.id, { sourceOffset })} />}
        {edge.data?.targetSide && <Slider label="Target position along side" value={edge.data.targetOffset ?? 0.5} min={0.1} max={0.9} step={0.05} onChange={(targetOffset) => onUpdate(edge.id, { targetOffset })} />}
        {(edge.data?.pathStyle ?? 'smooth') === 'curved' ? (
          <Slider label="Curve tension" value={edge.data?.curvature ?? 0.5} min={0.1} max={1} step={0.05} onChange={(curvature) => onUpdate(edge.id, { curvature })} />
        ) : (edge.data?.pathStyle ?? 'smooth') === 'straight' ? null : (
          <>
            <Slider label="Bend position (middle segment)" value={edge.data?.bend ?? 0.5} min={0.05} max={0.95} step={0.05} onChange={(bend) => onUpdate(edge.id, { bend })} />
            <Slider label="Exit length (when looping around)" value={edge.data?.stub ?? 24} min={8} max={140} step={4} unit="px" onChange={(stub) => onUpdate(edge.id, { stub })} />
          </>
        )}
        <Slider label="Label position along the edge" value={edge.data?.labelPos ?? 0.5} min={0.1} max={0.9} step={0.05} onChange={(labelPos) => onUpdate(edge.id, { labelPos })} />
        <div className="flex items-center justify-between gap-3">
          <span className="text-[10px] leading-relaxed text-ink-5">Drag the label on the canvas to place it anywhere near the line.</span>
          <button
            type="button"
            onClick={() => onUpdate(edge.id, { labelPos: undefined, labelDx: undefined, labelDy: undefined })}
            className="shrink-0 rounded-md border border-line-strong bg-surface-2 px-2 py-1 text-[10px] text-ink-3 hover:bg-surface-3"
          >
            Reset label
          </button>
        </div>
        <p className="text-[10px] leading-relaxed text-ink-5">
          Tip: select an edge on the canvas and drag its end dots around a node, drag the diamond to move the bend, or drop an end on another service to reconnect.
        </p>
        <button
          type="button"
          onClick={() => resetEdgeRouting(edge.id)}
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-line-strong bg-surface-2 px-2 py-1.5 text-[11px] text-ink-3 hover:bg-surface-3"
        >
          <RotateCcw size={12} /> Reset routing to automatic
        </button>
      </Section>

      <label className="block">
        <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-ink-5">Protocol</span>
        <select
          className={fieldClass}
          value={protocol}
          onChange={(event) => updateProtocol(event.target.value)}
        >
          {EDGE_PROTOCOLS.map((protocol) => (
            <option key={protocol} value={protocol}>
              {protocol}
            </option>
          ))}
        </select>
      </label>

      {edge.data?.credential !== undefined && (
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-ink-5">
            Credential used
          </span>
          <select
            className={fieldClass}
            value={edge.data.credential}
            onChange={(event) => {
              const credential = event.target.value as 'AccessKey' | 'IAM Role' | 'None';
              onUpdate(edge.id, { credential, label: credential === 'AccessKey' ? '🔑 AccessKey' : credential === 'IAM Role' ? 'IAM role (temporary credentials)' : 'No credential' });
            }}
          >
            <option value="AccessKey">AccessKey (static IAM user keys on disk)</option>
            <option value="IAM Role">IAM Role (instance profile, temporary credentials)</option>
            <option value="None">None</option>
          </select>
        </label>
      )}

      <label className="block">
        <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-ink-5">
          Relationship
        </span>
        <select
          className={fieldClass}
          value={edge.data?.relationship ?? 'traffic'}
          onChange={(event) => updateRelationship(event.target.value as EdgeRelationship)}
        >
          {EDGE_RELATIONSHIPS.map((relationship) => (
            <option key={relationship.value} value={relationship.value}>
              {relationship.label}
            </option>
          ))}
        </select>
        <span className="mt-1 block text-[9px] leading-relaxed text-ink-5">
          Use &quot;Redrive to DLQ&quot; for a queue → Dead-Letter Queue policy link.
        </span>
      </label>

      <label className="block">
        <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-ink-5">Port</span>
        <input
          className={fieldClass}
          value={port}
          placeholder="443"
          onChange={(event) => updatePort(event.target.value)}
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-ink-5">
          Edge Label
        </span>
        <input
          className={fieldClass}
          value={edge.data?.label || ''}
          placeholder="e.g. HTTPS :443"
          onChange={(event) => onUpdate(edge.id, { label: event.target.value })}
        />
      </label>

      <label className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface-2/40 p-3">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-4">
          Animated (Dashed Flow)
        </span>
        <input
          type="checkbox"
          checked={!!edge.animated}
          onChange={(event) => onUpdateMeta(edge.id, { animated: event.target.checked })}
          className="h-4 w-4 accent-accent"
        />
      </label>

      <p className="text-[10px] leading-relaxed text-ink-5">
        Changes are reflected immediately in the exported Mermaid diagram and Markdown specification.
      </p>
    </div>
  );
}
