import { useMemo, useState } from 'react';
import {
  Boxes,
  Brain,
  Cpu,
  Database,
  HardDrive,
  Network,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Waypoints,
  type LucideIcon,
} from 'lucide-react';
import { AWS_CATALOG, multiAzSubnetConfig } from '../data/awsCatalog';
import { useArchStore } from '../store/useArchStore';
import { useUiStore } from '../store/useUiStore';
import { serviceTextColor } from '../theme';
import { confirmAndClearCanvas } from '../utils/canvasReset';
import type { AwsServiceType, ServiceCategory } from '../types/architecture';

const CATEGORY_ICONS: Record<ServiceCategory, LucideIcon> = {
  Networking: Network,
  Compute: Cpu,
  Database: Database,
  Storage: HardDrive,
  'Integration & Edge': Waypoints,
  'Security & Identity': ShieldCheck,
  'AI & Machine Learning': Brain,
};

const CATEGORY_ORDER: ServiceCategory[] = [
  'Networking',
  'Compute',
  'Database',
  'Storage',
  'Integration & Edge',
  'Security & Identity',
  'AI & Machine Learning',
];

interface PaletteEntry {
  type: AwsServiceType;
  variant?: 'multi-az';
}

const TEMPLATES: { key: 'three-tier' | 'serverless-event'; title: string; description: string }[] = [
  { key: 'three-tier', title: '3-Tier Web App', description: 'VPC, ALB tier, app workers, cache & RDS' },
  { key: 'serverless-event', title: 'Serverless API', description: 'CloudFront → Lambda → SQS → DynamoDB' },
];

export default function Sidebar() {
  const [search, setSearch] = useState('');
  const theme = useUiStore((s) => s.theme);
  const addServiceNode = useArchStore((s) => s.addServiceNode);
  const loadTemplate = useArchStore((s) => s.loadTemplate);
  const nodeCount = useArchStore((s) => s.nodes.length);
  const region = useArchStore((s) => s.region);

  const grouped = useMemo(() => {
    const query = search.trim().toLowerCase();
    const result: Record<ServiceCategory, AwsServiceType[]> = {
      Networking: [],
      Compute: [],
      Database: [],
      Storage: [],
      'Integration & Edge': [],
      'Security & Identity': [],
      'AI & Machine Learning': [],
    };

    (Object.keys(AWS_CATALOG) as AwsServiceType[]).forEach((type) => {
      const def = AWS_CATALOG[type];
      const haystack = `${def.name} ${def.shortName} ${def.category}`.toLowerCase();
      if (query && !haystack.includes(query)) return;
      result[def.category].push(type);
    });

    return result;
  }, [search]);

  const handleAdd = (type: AwsServiceType, variant?: 'multi-az') => {
    const offset = (nodeCount % 6) * 30;
    addServiceNode(type, { x: 180 + offset, y: 140 + offset }, undefined, variant ? multiAzSubnetConfig(region) : undefined);
  };

  return (
    <aside className="flex min-h-0 w-full flex-1 flex-col border-r border-line bg-surface/90">
      <div className="border-b border-line p-3">
        <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-ink-4">
          <Boxes size={13} /> Service Palette
        </div>
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-2.5 text-ink-5" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search AWS services…"
            className="w-full rounded-lg border border-line-strong/70 bg-surface-2 py-2 pl-8 pr-2 text-xs text-ink placeholder:text-ink-6 outline-none focus:border-accent"
          />
        </div>
        <p className="mt-2 text-[10px] leading-relaxed text-ink-5">
          Drag onto the canvas or click to add. Drop inside a container to auto-parent it.
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {CATEGORY_ORDER.map((category) => {
          const services = grouped[category];
          if (services.length === 0) return null;
          const CategoryIcon = CATEGORY_ICONS[category];

          return (
            <section key={category} className="mb-5">
              <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-ink-5">
                <CategoryIcon size={11} /> {category}
              </div>
              <div className="space-y-1">
                {services.flatMap((type): PaletteEntry[] => (type === 'subnet' ? [{ type }, { type, variant: 'multi-az' }] : [{ type }])).map(({ type, variant }) => {
                  const def = AWS_CATALOG[type];
                  return (
                    <button
                      key={variant ? `${type}-${variant}` : type}
                      type="button"
                      draggable
                      onDragStart={(event) => {
                        event.dataTransfer.setData('application/aws-service', type);
                        if (variant) event.dataTransfer.setData('application/aws-variant', variant);
                        event.dataTransfer.effectAllowed = 'move';
                      }}
                      onClick={() => handleAdd(type, variant)}
                      className="group flex w-full items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left transition-colors hover:border-line-strong hover:bg-surface-3/60"
                    >
                      <span
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[10px] font-bold"
                        style={{ backgroundColor: `${def.color}22`, color: serviceTextColor(def.color, theme) }}
                      >
                        {def.shortName.slice(0, 2)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11px] font-medium text-ink-2">{variant ? 'Multi-AZ Subnet' : def.name}</span>
                        <span className="block truncate text-[9px] text-ink-5">
                          {variant ? 'Container · spans 2+ AZs' : def.isContainer ? 'Container' : def.category}
                        </span>
                      </span>
                      <Plus size={13} className="shrink-0 text-ink-6 group-hover:text-accent" />
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}

        {CATEGORY_ORDER.every((category) => grouped[category].length === 0) && (
          <p className="px-2 py-6 text-center text-xs text-ink-5">No services match “{search}”.</p>
        )}
      </div>

      <div className="border-t border-line p-3">
        <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-ink-4">
          <Sparkles size={13} /> Starter Templates
        </div>
        <div className="space-y-1.5">
          {TEMPLATES.map((template) => (
            <button
              key={template.key}
              type="button"
              onClick={() => loadTemplate(template.key)}
              className="w-full rounded-lg border border-line bg-surface-2/60 px-2.5 py-2 text-left transition-colors hover:border-accent/50 hover:bg-surface-3/70"
            >
              <span className="block text-[11px] font-semibold text-ink-2">{template.title}</span>
              <span className="block text-[9px] leading-snug text-ink-5">{template.description}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void confirmAndClearCanvas()}
          className="mt-2 flex w-full items-center gap-2 rounded-lg border border-line bg-surface-2/60 px-2.5 py-2 text-left transition-colors hover:border-danger/50 hover:bg-surface-3/70"
        >
          <Trash2 size={13} className="shrink-0 text-ink-5" />
          <span>
            <span className="block text-[11px] font-semibold text-ink-2">Clear Canvas</span>
            <span className="block text-[9px] leading-snug text-ink-5">Empty diagram, no starter nodes</span>
          </span>
        </button>
      </div>
    </aside>
  );
}
