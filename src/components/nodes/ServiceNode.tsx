import { memo, useMemo } from 'react';
import { Handle, Position, useConnection, type NodeProps } from '@xyflow/react';
import {
  Search,
  BadgeCheck,
  Bot,
  Brain,
  Bug,
  Crown,
  FileText,
  Mic,
  Radar,
  ScanEye,
  ScanSearch,
  ScanText,
  ShieldPlus,
  Target,
  UsersRound,
  Volume2,
  Eye,
  Cable,
  Gauge,
  Router,
  ShieldCheck,
  Cloud,
  Cpu,
  Fingerprint,
  Flame,
  FolderTree,
  KeyRound,
  Layers,
  Lock,
  Monitor,
  Database,
  Globe,
  Camera,
  HardDrive,
  Layers2,
  MessageSquare,
  Network,
  Plug,
  RadioTower,
  Server,
  Shield,
  ShieldAlert,
  User,
  UserCheck,
  Users,
  Waypoints,
  Workflow,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useReadOnly } from '../../context/ReadOnlyContext';
import { AWS_CATALOG } from '../../data/awsCatalog';
import { getRegionRates } from '../../data/pricingData';
import { useArchitectureLint } from '../../hooks/useArchitectureLint';
import { type AppNode, useArchStore } from '../../store/useArchStore';
import { useUiStore } from '../../store/useUiStore';
import { selectNodeMonthlyCost } from '../../utils/natTraffic';
import { serviceTextColor } from '../../theme';
import type { AwsServiceType } from '../../types/architecture';
import FindingBadge from './FindingBadge';

const SERVICE_ICONS: Record<AwsServiceType, LucideIcon> = {
  vpc: Layers2,
  subnet: Layers2,
  igw: Globe,
  alb: Network,
  vpce: Plug,
  ec2: Server,
  asg: Layers,
  efs: FolderTree,
  'nat-gateway': Waypoints,
  lambda: Zap,
  api: Globe,
  worker: Cpu,
  rds: Database,
  aurora: Database,
  dms: Waypoints,
  ebs: HardDrive,
  'ebs-snapshot': Camera,
  'instance-store': HardDrive,
  s3: Cloud,
  sns: RadioTower,
  sqs: MessageSquare,
  eventbridge: Cable,
  'customer-gateway': Router,
  'vpn-gateway': ShieldCheck,
  cloudwatch: Gauge,
  'step-functions': Workflow,
  elasticache: Layers2,
  cloudfront: Cloud,
  dynamodb: Database,
  'route53-resolver-endpoint': Waypoints,
  nacl: ShieldAlert,
  'onprem-host': Server,
  'vpc-peering': Network,
  client: Monitor,
  'iam-user': User,
  'iam-role': UserCheck,
  'cognito-user-pool': Users,
  'cognito-identity-pool': Fingerprint,
  waf: Flame,
  'secrets-manager': KeyRound,
  kms: Lock,
  'iam-root': Crown,
  'iam-group': UsersRound,
  'target-group': Target,
  'acm-certificate': BadgeCheck,
  shield: ShieldPlus,
  guardduty: Radar,
  inspector: Bug,
  macie: ScanSearch,
  detective: Eye,
  rekognition: ScanEye,
  textract: ScanText,
  comprehend: Brain,
  transcribe: Mic,
  polly: Volume2,
  lex: Bot,
  kendra: Search,
  sagemaker: FileText,
};

const HANDLES = [
  { id: 'top', position: Position.Top },
  { id: 'right', position: Position.Right },
  { id: 'bottom', position: Position.Bottom },
  { id: 'left', position: Position.Left },
];

const ServiceNode = memo(({ id, data, selected }: NodeProps<AppNode>) => {
  const region = useArchStore((s) => s.region);
  const prices = useArchStore((s) => s.prices);
  const theme = useUiStore((s) => s.theme);
  const securityGroups = useArchStore((s) => s.securityGroups);
  const updateNodeLabel = useArchStore((s) => s.updateNodeLabel);
  const readOnly = useReadOnly();
  const connection = useConnection();
  const connecting = connection.inProgress;
  const isHoverTarget = connecting && connection.toNode?.id === id && connection.fromNode?.id !== id;
  const { findings } = useArchitectureLint();
  const nodeFindings = findings.filter((finding) => finding.targetId === id);

  const def = AWS_CATALOG[data.serviceType];
  const Icon = SERVICE_ICONS[data.serviceType];
  const rates = useMemo(() => getRegionRates(region, prices), [region, prices]);
  // NAT Gateways are billed for the traffic routed through them, which depends on other nodes.
  const graphAwareCost = useArchStore((s) =>
    data.serviceType === 'nat-gateway' ? selectNodeMonthlyCost(s, id) : null
  );
  const monthlyCost = graphAwareCost ?? def.calculateMonthlyCost(data.config, rates).monthly;
  const attachedGroups = (data.securityGroupIds || [])
    .map((sgId) => securityGroups.find((sg) => sg.id === sgId)?.name || sgId)
    .slice(0, 3);
  const isDlq =
    data.serviceType === 'sqs' &&
    (data.config?.queueRole === 'Dead-Letter Queue' ||
      data.config?.isDlq === true ||
      /dlq|dead[\s-]?letter/i.test(id) ||
      /dlq|dead[\s-]?letter/i.test(data.label));
  const shortName = isDlq ? 'DLQ' : def.shortName;
  const isSynchronousEndpoint =
    (data.serviceType === 'api' || data.serviceType === 'worker') &&
    data.config?.synchronous === true;

  return (
    <div
      className={`group relative w-[196px] rounded-xl border bg-surface-2/95 shadow-lg shadow-shadow transition-colors ${
        selected
          ? 'border-accent ring-2 ring-accent/40'
          : 'border-line-strong/80 hover:border-ink-6'
      }`}
    >
      <FindingBadge findings={nodeFindings} />

      {HANDLES.map((handle) => (
        <Handle
          key={handle.id}
          id={handle.id}
          type="source"
          position={handle.position}
          className={`!flex !h-5 !w-5 !items-center !justify-center !rounded-full !border-0 !bg-transparent transition-opacity after:block after:h-2.5 after:w-2.5 after:rounded-full after:border-2 after:border-canvas after:bg-accent after:transition-transform after:content-[''] hover:after:scale-150 ${
            readOnly ? '!pointer-events-none !opacity-0' : connecting || selected ? '!opacity-100' : '!opacity-0 group-hover:!opacity-100'
          }`}
        />
      ))}
      {/* Whole-card drop zone: while dragging a link, releasing anywhere on the card connects. */}
      {!readOnly && (
        <Handle
          id="body"
          type="source"
          position={Position.Top}
          isConnectableStart={false}
          className={`!absolute !inset-0 !h-full !w-full !translate-x-0 !translate-y-0 !rounded-xl !border-0 !bg-transparent ${
            connecting ? '!pointer-events-auto' : '!pointer-events-none'
          }`}
        />
      )}
      {isHoverTarget && (
        <div
          className={`pointer-events-none absolute -inset-1 rounded-2xl ring-2 ${
            connection.isValid === false ? 'bg-danger/10 ring-danger' : 'bg-success/10 ring-success'
          }`}
        />
      )}

      <div className="flex items-center gap-2 border-b border-line-strong/40 px-2.5 py-2">
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
          style={{ backgroundColor: `${def.color}25`, color: serviceTextColor(def.color, theme) }}
        >
          <Icon size={15} />
        </span>
        {readOnly ? (
          <span
            className="min-w-0 flex-1 truncate px-1 py-0.5 text-[12px] font-semibold text-ink"
            title={data.label}
          >
            {data.label}
          </span>
        ) : (
          <input
            className="nodrag min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-[12px] font-semibold text-ink outline-none hover:border-line-strong focus:border-accent/70 focus:bg-surface"
            value={data.label}
            onChange={(event) => updateNodeLabel(id, event.target.value)}
            aria-label="Node label"
          />
        )}
        <span
          className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide"
          style={{
            backgroundColor: `${isDlq ? '#f87171' : def.color}1f`,
            color: serviceTextColor(isDlq ? '#f87171' : def.color, theme),
          }}
        >
          {shortName}
        </span>
      </div>

      <div className="px-2.5 py-2">
        <div className="truncate font-mono text-[10px] text-ink-4" title={def.getSpecSummary(data.config)}>
          {def.getSpecSummary(data.config)}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1">
          {(data.serviceType === 'api' || data.serviceType === 'worker') && (
            <span
              className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                isSynchronousEndpoint
                  ? 'border-danger/40 bg-danger/10 text-danger-ink'
                  : 'border-success/40 bg-success/10 text-success-ink'
              }`}
              title={
                isSynchronousEndpoint
                  ? 'Synchronous: callers wait for this step to finish'
                  : 'Asynchronous: work is buffered or published without waiting'
              }
            >
              {isSynchronousEndpoint ? 'Sync' : 'Async'}
            </span>
          )}
          <span className="rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-[10px] font-medium text-success-ink">
            ${monthlyCost.toFixed(2)}/mo
          </span>
          {attachedGroups.map((name) => (
            <span
              key={name}
              className="flex items-center gap-0.5 rounded-full border border-accent/25 bg-accent/10 px-1.5 py-0.5 text-[9px] text-accent-hover"
              title={name}
            >
              <Shield size={9} /> {name.length > 14 ? `${name.slice(0, 13)}…` : name}
            </span>
          ))}
          {attachedGroups.length === 0 && def.supportsSecurityGroups && (
            <span className="text-[9px] text-ink-6">no SG attached</span>
          )}
        </div>
      </div>
    </div>
  );
});

ServiceNode.displayName = 'ServiceNode';

export default ServiceNode;
