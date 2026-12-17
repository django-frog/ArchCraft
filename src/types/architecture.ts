export type AwsServiceType =
  | 'vpc'
  | 'subnet'
  | 'igw'
  | 'nat-gateway'
  | 'alb'
  | 'vpce'
  | 'ec2'
  | 'asg'
  | 'lambda'
  | 'api'
  | 'worker'
  | 'rds'
  | 'aurora'
  | 'dms'
  | 'ebs'
  | 'ebs-snapshot'
  | 'instance-store'
  | 'efs'
  | 's3'
  | 'sns'
  | 'sqs'
  | 'eventbridge'
  | 'customer-gateway'
  | 'vpn-gateway'
  | 'cloudwatch'
  | 'step-functions'
  | 'elasticache'
  | 'cloudfront'
  | 'dynamodb'
  | 'route53-resolver-endpoint'
  | 'nacl'
  | 'onprem-host'
  | 'vpc-peering'
  | 'client'
  | 'iam-user'
  | 'iam-role'
  | 'cognito-user-pool'
  | 'cognito-identity-pool'
  | 'waf'
  | 'secrets-manager'
  | 'kms'
  | 'iam-root'
  | 'iam-group'
  | 'target-group'
  | 'acm-certificate'
  | 'shield'
  | 'guardduty'
  | 'inspector'
  | 'macie'
  | 'detective'
  | 'rekognition'
  | 'textract'
  | 'comprehend'
  | 'transcribe'
  | 'polly'
  | 'lex'
  | 'kendra'
  | 'sagemaker';

/** Semantics of a connection, used by the challenge evaluator and the inspector. */
export type EdgeRelationship =
  | 'traffic'
  | 'invoke'
  | 'publish'
  | 'subscribe'
  | 'consume'
  | 'redrive';

export type ServiceCategory =
  | 'Networking'
  | 'Compute'
  | 'Database'
  | 'Storage'
  | 'Integration & Edge'
  | 'Security & Identity'
  | 'AI & Machine Learning';

export interface RouteTableEntry {
  destination: string;
  target: string;
}

/** Deterministic tier purpose so the challenge evaluator can tell app and data subnets apart. */
export type SubnetPurpose = 'General' | 'Application' | 'Data';

export interface SubnetConfig {
  tier: 'Public' | 'Private';
  /** Optional on legacy projects; new challenges set this explicitly. */
  purpose?: SubnetPurpose;
  cidr: string;
  az: string;
  /** Diagram shorthand: one subnet box that spans several AZs (e.g. for an ALB or ASG). */
  multiAz?: boolean;
  azs?: string[];
  mapPublicIpOnLaunch: boolean;
  /** Display-only name for the embedded route table, e.g. "public-rt". */
  routeTableName?: string;
  routeTable: RouteTableEntry[];
}

export interface AlbConfig {
  scheme: 'internet-facing' | 'internal';
  /** Capacity units kept warm (new connections / active connections / rules). */
  lcuEstimate: number;
  /** Monthly processed bytes, used to derive additional byte LCUs. */
  dataProcessedGb: number;
}

export interface VpceConfig {
  endpointType: 'Gateway (S3/DynamoDB)' | 'Interface (PrivateLink)';
  targetService: 's3' | 'dynamodb' | 'sqs' | 'secretsmanager' | 'ssm';
  /** Number of interface ENIs (one per AZ) for PrivateLink endpoints. */
  azCount: number;
  dataProcessedGb: number;
}

export interface SecurityRule {
  id: string;
  direction: 'inbound' | 'outbound';
  protocol: 'TCP' | 'UDP' | 'ICMP' | 'ALL';
  portRange: string;
  sourceOrDest: string; // e.g., "0.0.0.0/0" or "sg-app-tier"
  /** When set, this rule references another Security Group instead of a CIDR. */
  sourceSecurityGroupId?: string;
  description: string;
}

export interface NaclRule {
  id: string;
  /** Evaluation order: the lowest number is checked first. Missing numbers fall back to list order (100, 200, ...). */
  ruleNumber?: number;
  direction: 'inbound' | 'outbound';
  protocol: 'TCP' | 'UDP' | 'TCP/UDP' | 'ALL';
  portRange: string; // e.g. "53", "1024-65535", "ALL"
  cidr: string;
  action: 'ALLOW' | 'DENY';
  description?: string;
}

export interface ResolverForwardingRule {
  id: string;
  domainName: string;
  targetIps: string; // comma-separated IPs for simple UI editing
}

export interface Route53ResolverEndpointConfig {
  direction: 'inbound' | 'outbound';
  vpcId?: string;
  subnetIds: string[]; // subnet node IDs / names placed in
  azs: string[]; // explicit AZs for evaluator clarity
  allowedSourceCidr?: string;
  forwardingRules?: ResolverForwardingRule[];
}

export interface NaclConfig {
  attachedSubnetId: string;
  rules: NaclRule[];
}

export interface OnPremHostConfig {
  privateIp: string;
  services: string[]; // e.g. ["dns-forwarder", "corp-app"]
  forwardsDnsFor?: string;
}

export interface VpcPeeringConfig {
  requesterVpcId: string;
  accepterVpcId: string;
  status: 'active' | 'pending-acceptance';
}

export interface SecurityGroup {
  id: string;
  name: string;
  vpcId?: string;
  description: string;
  rules: SecurityRule[];
}

export interface AwsNodeData extends Record<string, unknown> {
  label: string;
  serviceType: AwsServiceType;
  config: Record<string, any>;
  securityGroupIds: string[];
  notes?: string;
}

export type EdgePathStyle = 'smooth' | 'step' | 'curved' | 'straight';
export type EdgeLineStyle = 'solid' | 'dashed' | 'dotted';
export type EdgeArrow = 'end' | 'start' | 'both' | 'none';
export type EdgeSide = 'top' | 'right' | 'bottom' | 'left';

export interface AwsEdgeData extends Record<string, unknown> {
  /** How the source authenticates to the target: static IAM user keys or a role's temporary credentials. */
  credential?: 'AccessKey' | 'IAM Role' | 'None';
  protocol: string;
  port: string;
  label?: string;
  /** Distinguishes normal traffic from event fan-out / redrive relationships. */
  relationship?: EdgeRelationship;
  /** Line shape; rounded right-angle by default. */
  pathStyle?: EdgePathStyle;
  lineStyle?: EdgeLineStyle;
  /** Stroke width in px (default 1.75). */
  width?: number;
  /** Stroke colour; theme default when unset. */
  color?: string;
  arrow?: EdgeArrow;
  /** Connection points. Unset means "face the other node". */
  sourceSide?: EdgeSide;
  targetSide?: EdgeSide;
  /** Position along the chosen side (0-1). */
  sourceOffset?: number;
  targetOffset?: number;
  /** Where the middle segment sits between the nodes (0-1, default 0.5). */
  bend?: number;
  /** Length of the exit segment when the route has to loop around (px). */
  stub?: number;
  /** Curve tension for curved edges (0.1-1). */
  curvature?: number;
  /** Label position along the edge (0-1); unset places it above the longest horizontal run. */
  labelPos?: number;
  /** Free offset of the label from its spot on the edge, in px (set by dragging the label). */
  labelDx?: number;
  labelDy?: number;
}

export const EDGE_STYLE_KEYS = [
  'pathStyle', 'lineStyle', 'width', 'color', 'arrow', 'sourceSide', 'targetSide',
  'sourceOffset', 'targetOffset', 'bend', 'stub', 'curvature', 'labelPos', 'labelDx', 'labelDy',
] as const;

/** Exact React Flow camera framing, persisted so exports and shared links restore the same view. */
export interface CanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

/** One line of a transparent, region-aware AWS billing breakdown. */
export interface CostLineItem {
  label: string;
  amount: number;
}

export interface CostEstimate {
  monthly: number;
  lineItems: CostLineItem[];
}

export interface RdsEngineRates {
  /** USD per instance-hour, keyed by RDS instance class. */
  singleAz: Record<string, number>;
  multiAz: Record<string, number>;
  /** USD per GB-month of gp3 storage. */
  storage: { singleAz: number; multiAz: number };
}

/** Normalized On-Demand rates for one AWS region. All values are USD. */
export interface RegionRates {
  /** USD per instance-hour. */
  ec2: Record<string, number>;
  rds: { engines: Record<'postgresql' | 'mysql', RdsEngineRates> };
  /** gp3 storage USD per GB-month, provisioned IOPS above free tier, and throughput above free tier. */
  ebs: { gp3Gb: number; gp3Iops: number; gp3ThroughputMbps?: number };
  /** `requests` is USD per 1M requests; `gbSeconds` is USD per GB-second; `ephemeralStorageGbSecond` is USD per GB-second above 512 MB. */
  lambda: { requests: number; gbSeconds: number; ephemeralStorageGbSecond?: number };
  /** Storage is USD per GB-month; `putRequests`/`getRequests` are USD per 1,000 requests. */
  s3: { standard: number; standardIa: number; putRequests: number; getRequests?: number };
  /** EFS Standard storage in USD per GB-month. */
  efs: { standardGb: number };
  /** NAT Gateway USD per hour and USD per GB processed. */
  vpc: { natGatewayHourly: number; natGatewayDataGb: number };
  /** ALB fixed hourly charge and per-LCU-hour capacity charge. */
  alb: { hourly: number; lcuHourly: number };
  /** Interface VPC endpoint: hourly charge per AZ and USD per GB processed. */
  vpce: { interfaceHourly: number; interfaceDataGb: number };
  /** USD per node-hour, keyed by cache node type. */
  elasticache: Record<string, number>;
  /** `wru` / `rru` are USD per million request units; storage is USD per GB-month. */
  dynamodb: { wru: number; rru: number; storageGb: number };
  /** Data transfer is USD per GB; `requests` is USD per 1M HTTPS requests. */
  cloudfront: { dataTransferOutGb: number; requests: number };
}

export interface AwsPricesFile {
  syncedAt: string;
  source: string;
  regions: Record<string, RegionRates>;
}

export interface ServiceDefinition {
  type: AwsServiceType;
  name: string;
  shortName: string;
  category: ServiceCategory;
  color: string;
  isContainer?: boolean;
  supportsSecurityGroups?: boolean;
  defaultConfig: Record<string, any>;
  calculateMonthlyCost: (config: Record<string, any>, regionRates: RegionRates) => CostEstimate;
  getSpecSummary: (config: Record<string, any>) => string;
}
