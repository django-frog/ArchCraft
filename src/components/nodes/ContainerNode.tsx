import { memo } from 'react';
import { Handle, NodeResizer, Position, type NodeProps } from '@xyflow/react';
import { Boxes, Globe, Layers, Layers2, MapPin, Route } from 'lucide-react';
import { useReadOnly } from '../../context/ReadOnlyContext';
import { AWS_CATALOG } from '../../data/awsCatalog';
import { useArchitectureLint } from '../../hooks/useArchitectureLint';
import { type AppNode, useArchStore } from '../../store/useArchStore';
import { useUiStore } from '../../store/useUiStore';
import { serviceTextColor, THEME_RUNTIME } from '../../theme';
import type { RouteTableEntry } from '../../types/architecture';
import { subnetAzs } from '../../utils/vpcGraph';
import FindingBadge from './FindingBadge';

const ContainerNode = memo(({ id, data, selected }: NodeProps<AppNode>) => {
  const selectNode = useArchStore((s) => s.setSelectedNode);
  const theme = useUiStore((s) => s.theme);
  const runtime = THEME_RUNTIME[theme];
  const readOnly = useReadOnly();
  const { findings } = useArchitectureLint();
  const nodeFindings = findings.filter((finding) => finding.targetId === id);

  const def = AWS_CATALOG[data.serviceType];

  const isVpc = data.serviceType === 'vpc';
  const tier = String(data.config.tier || 'Private');
  const isPublic = tier === 'Public';
  const multiAz = !isVpc && data.config.multiAz === true;
  const azs = multiAz ? subnetAzs({ data } as AppNode) : [];

  const routes: RouteTableEntry[] = Array.isArray(data.config.routeTable) ? data.config.routeTable : [];
  const defaultRoute = routes.find((route) => String(route?.destination ?? '').trim() === '0.0.0.0/0');
  const defaultRouteTarget = String(defaultRoute?.target ?? '');
  const defaultRouteLabel = defaultRoute
    ? `0.0.0.0/0 → ${defaultRouteTarget || '—'}`
    : 'no default route';

  const border = isVpc
    ? 'border-violet/70 border-dashed'
    : isPublic
      ? 'border-cyan/70'
      : 'border-warning/70';

  const headerBg = isVpc ? 'bg-violet/10' : isPublic ? 'bg-cyan/10' : 'bg-warning/10';

  const accent = isVpc ? runtime.resizerViolet : isPublic ? runtime.resizerCyan : runtime.resizerAmber;
  const surface = isVpc
    ? 'bg-container-vpc'
    : isPublic
      ? 'bg-container-public'
      : 'bg-container-private';

  return (
    <div
      className={`relative h-full w-full overflow-hidden rounded-xl border-2 ${multiAz ? 'border-dashed' : ''} ${border} ${surface} ${
        selected ? 'ring-2 ring-accent/50 ring-offset-2 ring-offset-canvas' : ''
      }`}
      onDoubleClick={() => {
        if (!readOnly) selectNode(id);
      }}
    >
      <FindingBadge findings={nodeFindings} />
      {multiAz && (
        <div className="absolute inset-y-0 left-0 flex w-full pointer-events-none" aria-hidden>
          {azs.map((zone, i) => (
            <div key={zone} className={`h-full flex-1 ${i > 0 ? 'border-l border-dashed border-line-strong/50' : ''}`}>
              <span className="absolute bottom-1.5 text-[9px] font-medium uppercase tracking-wide text-ink-5" style={{ left: `calc(${(i / azs.length) * 100}% + 8px)` }}>
                {zone}
              </span>
            </div>
          ))}
        </div>
      )}

      <NodeResizer
        minWidth={isVpc ? 420 : 320}
        minHeight={isVpc ? 320 : 240}
        isVisible={selected && !readOnly}
        color={accent}
        handleStyle={{
          width: 12,
          height: 12,
          borderRadius: 3,
          border: `2px solid ${accent}`,
          background: runtime.resizerHandle,
        }}
        lineStyle={{ borderColor: accent, borderWidth: 1.5 }}
      />

      <div className={`border-b border-line-strong/40 px-3 py-2.5 ${headerBg}`}>
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
            style={{ backgroundColor: `${def.color}22`, color: serviceTextColor(def.color, theme) }}
          >
            {isVpc ? <Boxes size={15} /> : <Layers2 size={15} />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
              <div className="min-w-0">
                <div className="truncate text-[13px] font-semibold leading-tight text-ink">{data.label}</div>
                <div className="mt-0.5 text-[10px] uppercase tracking-wider text-ink-4">
                  {isVpc ? 'Virtual Private Cloud' : `${tier} Subnet${multiAz ? ' · Multi-AZ' : ''}`}
                </div>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {isVpc ? (
                <>
                  <span className="rounded-md border border-violet/30 bg-violet/15 px-1.5 py-0.5 font-mono text-[10px] text-violet-ink">
                    CIDR {String(data.config.cidr || '—')}
                  </span>
                  <span className="flex items-center gap-1 rounded-md border border-violet/30 bg-violet/15 px-1.5 py-0.5 text-[10px] text-violet-ink">
                    <Route size={10} /> {Number(data.config.natGateways || 0)} NAT GW
                  </span>
                </>
              ) : (
                <>
                  <span className="rounded-md border border-line-strong/50 bg-surface/40 px-1.5 py-0.5 font-mono text-[10px] text-ink-2">
                    {String(data.config.cidr || '—')}
                  </span>
                  {multiAz ? (
                    <span
                      className="flex items-center gap-1 rounded-md border border-accent/40 bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-accent"
                      title={`Spans ${azs.join(', ')}`}
                    >
                      <Layers size={10} /> Multi-AZ · {azs.map((z) => z.replace(/^.*-(\d[a-z])$/, '$1')).join(' + ') || '—'}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 rounded-md border border-line-strong/50 bg-surface/40 px-1.5 py-0.5 text-[10px] text-ink-2">
                      <MapPin size={10} /> {String(data.config.az || '—')}
                    </span>
                  )}
                  {Boolean(data.config.mapPublicIpOnLaunch) && (
                    <span
                      className="flex items-center gap-1 rounded-md border border-cyan/25 bg-cyan/10 px-1.5 py-0.5 text-[10px] text-cyan-ink"
                      title="Map public IP on launch"
                    >
                      <Globe size={10} /> Auto public IP
                    </span>
                  )}
                  <span
                    className={`flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] ${
                      defaultRouteTarget === 'igw'
                        ? 'border-cyan/30 bg-cyan/10 text-cyan-ink'
                        : defaultRouteTarget === 'nat-gw'
                          ? 'border-warning/30 bg-warning/10 text-warning-ink'
                          : 'border-line-strong/50 bg-surface/40 text-ink-2'
                    }`}
                    title="Primary default route"
                  >
                    <Route size={10} />
                    <span className="truncate">{defaultRouteLabel}</span>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <Handle
        id="container-top"
        type="target"
        position={Position.Top}
        className={`!h-3 !w-3 !border-2 !border-canvas !bg-ink-6 opacity-0 ${
          readOnly ? '!pointer-events-none' : ''
        }`}
      />
      <Handle
        id="container-bottom"
        type="source"
        position={Position.Bottom}
        className={`!h-3 !w-3 !border-2 !border-canvas !bg-ink-6 opacity-0 ${
          readOnly ? '!pointer-events-none' : ''
        }`}
      />
    </div>
  );
});

ContainerNode.displayName = 'ContainerNode';

export default ContainerNode;
