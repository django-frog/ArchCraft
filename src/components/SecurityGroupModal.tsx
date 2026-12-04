import { useState } from 'react';
import { Plus, ShieldCheck, Trash, X } from 'lucide-react';
import { useArchStore } from '../store/useArchStore';
import type { SecurityRule } from '../types/architecture';

const inputClass =
  'w-full rounded-md border border-line-strong bg-surface-2 px-2 py-1.5 text-xs text-ink outline-none focus:border-accent';

function RuleForm({ sgId }: { sgId: string }) {
  const addSecurityRule = useArchStore((s) => s.addSecurityRule);
  const securityGroups = useArchStore((s) => s.securityGroups);
  const referenceable = securityGroups.filter((sg) => sg.id !== sgId);
  const [sourceKind, setSourceKind] = useState<'cidr' | 'sg'>('cidr');
  const [sourceSgId, setSourceSgId] = useState('');
  const [direction, setDirection] = useState<SecurityRule['direction']>('inbound');
  const [protocol, setProtocol] = useState<SecurityRule['protocol']>('TCP');
  const [portRange, setPortRange] = useState('443');
  const [sourceOrDest, setSourceOrDest] = useState('0.0.0.0/0');
  const [description, setDescription] = useState('');

  const submit = () => {
    if (!portRange.trim()) return;
    if (sourceKind === 'sg') {
      const referenced = referenceable.find((sg) => sg.id === sourceSgId) ?? referenceable[0];
      if (!referenced) return;
      addSecurityRule(sgId, {
        direction,
        protocol,
        portRange,
        sourceOrDest: referenced.name,
        sourceSecurityGroupId: referenced.id,
        description,
      });
    } else {
      if (!sourceOrDest.trim()) return;
      addSecurityRule(sgId, { direction, protocol, portRange, sourceOrDest, description });
    }
    setDescription('');
  };

  return (
    <div className="mt-3 space-y-2 rounded-lg border border-line bg-surface-2/40 p-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[7rem_6rem_8rem_1fr]">
        <label className="space-y-1 text-[10px] text-ink-5">
          Direction
          <select className={inputClass} value={direction} onChange={(e) => setDirection(e.target.value as SecurityRule['direction'])}>
            <option value="inbound">Inbound</option>
            <option value="outbound">Outbound</option>
          </select>
        </label>
        <label className="space-y-1 text-[10px] text-ink-5">
          Protocol
          <select className={inputClass} value={protocol} onChange={(e) => setProtocol(e.target.value as SecurityRule['protocol'])}>
            <option value="TCP">TCP</option>
            <option value="UDP">UDP</option>
            <option value="ICMP">ICMP</option>
            <option value="ALL">ALL</option>
          </select>
        </label>
        <label className="space-y-1 text-[10px] text-ink-5">
          Ports
          <input className={inputClass} value={portRange} placeholder="443 or 1024-65535" onChange={(e) => setPortRange(e.target.value)} />
        </label>
        <div className="col-span-2 space-y-1 text-[10px] text-ink-5 sm:col-span-1">
          <span>Source / Target</span>
          <div className="flex gap-1.5">
            <select
              className={`${inputClass} !w-20 shrink-0`}
              value={sourceKind}
              aria-label="Source type"
              onChange={(e) => setSourceKind(e.target.value as 'cidr' | 'sg')}
            >
              <option value="cidr">CIDR</option>
              <option value="sg">SG</option>
            </select>
            {sourceKind === 'cidr' ? (
              <input className={`${inputClass} min-w-0 flex-1`} value={sourceOrDest} placeholder="0.0.0.0/0" aria-label="CIDR" onChange={(e) => setSourceOrDest(e.target.value)} />
            ) : (
              <select
                className={`${inputClass} min-w-0 flex-1`}
                value={sourceSgId || referenceable[0]?.id || ''}
                aria-label="Referenced security group"
                onChange={(e) => setSourceSgId(e.target.value)}
              >
                {referenceable.map((sg) => (
                  <option key={sg.id} value={sg.id}>
                    {sg.name}
                  </option>
                ))}
                {referenceable.length === 0 && <option value="">No other groups</option>}
              </select>
            )}
          </div>
        </div>
      </div>
      <div className="flex gap-2">
        <input
          className={`${inputClass} min-w-0 flex-1`}
          value={description}
          placeholder="Description (optional)"
          aria-label="Rule description"
          onChange={(e) => setDescription(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
        />
        <button
          type="button"
          onClick={submit}
          className="flex shrink-0 items-center gap-1 rounded-md bg-accent-strong px-3 text-xs font-medium text-white hover:bg-accent-hover"
        >
          <Plus size={14} /> Add rule
        </button>
      </div>
    </div>
  );
}

export default function SecurityGroupModal({ onClose }: { onClose: () => void }) {
  const securityGroups = useArchStore((s) => s.securityGroups);
  const addSecurityGroup = useArchStore((s) => s.addSecurityGroup);
  const deleteSecurityGroup = useArchStore((s) => s.deleteSecurityGroup);
  const removeSecurityRule = useArchStore((s) => s.removeSecurityRule);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const createGroup = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    addSecurityGroup({
      name: trimmed,
      description: description.trim() || 'Custom security group',
      rules: [],
    });
    setName('');
    setDescription('');
  };

  return (
    <div
      data-shortcut-scope="modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-6 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-line-strong bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <div className="flex items-center gap-2">
            <ShieldCheck size={16} className="text-accent" />
            <h2 className="text-sm font-semibold text-ink">Security Group Manager</h2>
            <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[10px] text-ink-4">
              {securityGroups.length} groups
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-ink-5 hover:bg-surface-3 hover:text-ink-2"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <div className="rounded-lg border border-line bg-surface-2/40 p-3">
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-4">Create Security Group</h3>
            <div className="grid gap-2 sm:grid-cols-[14rem_1fr_auto] sm:items-end">
              <input
                className={inputClass}
                aria-label="Security group name"
                value={name}
                placeholder="sg-name"
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') createGroup();
                }}
              />
              <input
                className={`${inputClass} min-w-0`}
                aria-label="Security group description"
                value={description}
                placeholder="Description (optional)"
                onChange={(event) => setDescription(event.target.value)}
              />
              <button
                type="button"
                onClick={createGroup}
                className="flex shrink-0 items-center justify-center gap-1 rounded-md bg-accent-strong px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover"
              >
                <Plus size={14} /> Create
              </button>
            </div>
          </div>

          {securityGroups.map((sg) => (
            <div key={sg.id} className="rounded-lg border border-line bg-surface-2/30">
              <div className="flex items-start justify-between gap-3 border-b border-line px-3 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={13} className="shrink-0 text-accent" />
                    <span className="font-mono text-xs font-semibold text-ink">{sg.name}</span>
                    <span className="rounded bg-surface-3 px-1.5 py-0.5 text-[9px] text-ink-4">
                      {sg.rules.length} rules
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[10px] text-ink-5">{sg.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => deleteSecurityGroup(sg.id)}
                  className="flex shrink-0 items-center gap-1 rounded-md border border-danger/20 px-2 py-1 text-[10px] text-danger hover:bg-danger/10"
                >
                  <Trash size={11} /> Delete
                </button>
              </div>

              <div className="px-3 py-2">
                {sg.rules.length > 0 ? (
                  <table className="w-full text-left text-[10px]">
                    <thead className="text-ink-5">
                      <tr>
                        <th className="pb-1 font-medium">Direction</th>
                        <th className="pb-1 font-medium">Protocol</th>
                        <th className="pb-1 font-medium">Ports</th>
                        <th className="pb-1 font-medium">Source / Target</th>
                        <th className="pb-1 font-medium">Description</th>
                        <th className="pb-1" />
                      </tr>
                    </thead>
                    <tbody className="text-ink-3">
                      {sg.rules.map((rule) => (
                        <tr key={rule.id} className="border-t border-line/70">
                          <td className="py-1 pr-2">
                            <span
                              className={
                                rule.direction === 'inbound' ? 'text-success' : 'text-warning'
                              }
                            >
                              {rule.direction}
                            </span>
                          </td>
                          <td className="py-1 pr-2">{rule.protocol}</td>
                          <td className="py-1 pr-2 font-mono">{rule.portRange}</td>
                          <td className="py-1 pr-2 font-mono">
                            {rule.sourceSecurityGroupId ? (
                              <span title={rule.sourceSecurityGroupId}>
                                <span className="mr-1 rounded bg-accent/15 px-1 text-[9px] text-accent">SG</span>
                                {securityGroups.find((g) => g.id === rule.sourceSecurityGroupId)?.name ??
                                  `${rule.sourceOrDest} (deleted)`}
                              </span>
                            ) : (
                              rule.sourceOrDest
                            )}
                          </td>
                          <td className="py-1 pr-2 text-ink-5">{rule.description || '—'}</td>
                          <td className="py-1 text-right">
                            <button
                              type="button"
                              onClick={() => removeSecurityRule(sg.id, rule.id)}
                              className="rounded p-1 text-ink-6 hover:bg-danger/10 hover:text-danger"
                              aria-label="Remove rule"
                            >
                              <X size={12} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="py-1 text-[10px] text-ink-5">No rules defined.</p>
                )}

                <RuleForm sgId={sg.id} />
              </div>
            </div>
          ))}

          {securityGroups.length === 0 && (
            <p className="py-8 text-center text-xs text-ink-5">Create your first security group above.</p>
          )}
        </div>
      </div>
    </div>
  );
}
