import { Activity } from 'lucide-react';
import type { AppEdge, AppNode } from '../../store/useArchStore';
import type { AwsEdgeData, EdgeRelationship } from '../../types/architecture';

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

const fieldClass =
  'w-full rounded-md border border-line-strong bg-surface-2 px-2 py-1.5 text-xs text-ink outline-none focus:border-accent';

interface EdgeInspectorProps {
  edge: AppEdge;
  nodes: AppNode[];
  onUpdate: (edgeId: string, dataPatch: Partial<AwsEdgeData>) => void;
  onUpdateMeta: (edgeId: string, metaPatch: Partial<Pick<AppEdge, 'animated' | 'type'>>) => void;
}

export default function EdgeInspector({ edge, nodes, onUpdate, onUpdateMeta }: EdgeInspectorProps) {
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
      </div>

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
