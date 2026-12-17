import type {
  AwsServiceType,
  CostEstimate,
  CostLineItem,
  RdsEngineRates,
  ServiceDefinition,
} from '../types/architecture';
import { BUILTIN_REGION_RATES } from './pricingData';
import { S3_PROJECT_REGION } from './s3Config';
import { PURCHASING_MODELS, effectiveInstanceType, familyHourlyRate } from './ec2Pricing';

export const AWS_REGIONS: Record<string, { name: string }> = {
  'us-east-1': { name: 'US East (N. Virginia)' },
  'us-west-2': { name: 'US West (Oregon)' },
  'eu-west-1': { name: 'Europe (Ireland)' },
  'eu-central-1': { name: 'Europe (Frankfurt)' },
  'ap-south-1': { name: 'Asia Pacific (Mumbai)' },
  'ap-northeast-1': { name: 'Asia Pacific (Tokyo)' },
};

/** Availability zones available to subnets in each supported region. */
export const AWS_AVAILABILITY_ZONES: Record<string, string[]> = {
  'us-east-1': ['us-east-1a', 'us-east-1b', 'us-east-1c'],
  'us-west-2': ['us-west-2a', 'us-west-2b', 'us-west-2c'],
  'eu-west-1': ['eu-west-1a', 'eu-west-1b', 'eu-west-1c'],
  'eu-central-1': ['eu-central-1a', 'eu-central-1b', 'eu-central-1c'],
  'ap-south-1': ['ap-south-1a', 'ap-south-1b', 'ap-south-1c'],
  'ap-northeast-1': ['ap-northeast-1a', 'ap-northeast-1b', 'ap-northeast-1c'],
};

/** Starting config for a subnet that spans the first two Availability Zones of a region. */
export function multiAzSubnetConfig(region: string): Record<string, unknown> {
  const zones = getAvailabilityZones(region);
  return { multiAz: true, azs: zones.slice(0, 2), az: zones[0] };
}

export function getAvailabilityZones(region: string): string[] {
  return AWS_AVAILABILITY_ZONES[region] ?? ['a', 'b', 'c'].map((suffix) => `${region}${suffix}`);
}

const HOURS_PER_MONTH = 730;

const estimate = (lineItems: CostLineItem[]): CostEstimate => ({
  lineItems,
  monthly: lineItems.reduce((sum, item) => sum + item.amount, 0),
});

const rateLabel = (rate: number): string => {
  if (rate >= 0.01) return `$${rate.toFixed(4)}`;
  if (rate >= 0.0001) return `$${rate.toFixed(6)}`;
  return `$${rate.toPrecision(3)}`;
};

const fallbackRate = (rate: number | undefined, fallback: number): number =>
  typeof rate === 'number' && Number.isFinite(rate) ? rate : fallback;

export const AWS_CATALOG: Record<AwsServiceType, ServiceDefinition> = {
  vpc: {
    type: 'vpc',
    name: 'Amazon VPC',
    shortName: 'VPC',
    category: 'Networking',
    color: '#8b5cf6',
    isContainer: true,
    defaultConfig: {
      cidr: '10.0.0.0/16',
      natGateways: 1,
      dataProcessedGb: 100,
    },
    calculateMonthlyCost: (cfg, rates) => {
      const gateways = Math.max(0, Number(cfg.natGateways || 0));
      const gb = Math.max(0, Number(cfg.dataProcessedGb || 0));
      const hourly = fallbackRate(rates.vpc?.natGatewayHourly, BUILTIN_REGION_RATES.vpc.natGatewayHourly);
      const perGb = fallbackRate(rates.vpc?.natGatewayDataGb, BUILTIN_REGION_RATES.vpc.natGatewayDataGb);
      return estimate([
        {
          label: `${gateways} NAT Gateway${gateways === 1 ? '' : 's'} × ${HOURS_PER_MONTH} hrs × ${rateLabel(hourly)}/hr`,
          amount: gateways * HOURS_PER_MONTH * hourly,
        },
        {
          label: `NAT data processed (${gateways} × ${gb} GB × ${rateLabel(perGb)}/GB)`,
          amount: gateways * gb * perGb,
        },
      ]);
    },
    getSpecSummary: (cfg) => `${cfg.cidr} • ${cfg.natGateways || 0} NAT GW`,
  },

  subnet: {
    type: 'subnet',
    name: 'VPC Subnet',
    shortName: 'Subnet',
    category: 'Networking',
    color: '#06b6d4',
    isContainer: true,
    defaultConfig: {
      tier: 'Public',
      cidr: '10.0.1.0/24',
      az: 'us-east-1a',
      multiAz: false,
      azs: [],
      mapPublicIpOnLaunch: true,
      routeTable: [
        { destination: '10.0.0.0/16', target: 'local' },
        { destination: '0.0.0.0/0', target: 'igw' },
      ],
    },
    calculateMonthlyCost: () => estimate([{ label: 'Subnet (no AWS charge)', amount: 0 }]),
    getSpecSummary: (cfg) =>
      `${cfg.tier} • ${cfg.cidr} (${cfg.multiAz && Array.isArray(cfg.azs) && cfg.azs.length ? `Multi-AZ: ${cfg.azs.join(', ')}` : cfg.az})${cfg.mapPublicIpOnLaunch ? ' • auto public IP' : ''}`,
  },

  igw: {
    type: 'igw',
    name: 'Internet Gateway',
    shortName: 'IGW',
    category: 'Networking',
    color: '#f472b6',
    defaultConfig: {},
    calculateMonthlyCost: () => estimate([{ label: 'Internet Gateway (no AWS charge)', amount: 0 }]),
    getSpecSummary: () => 'VPC attach point • no hourly charge',
  },

  alb: {
    type: 'alb',
    name: 'Application Load Balancer',
    shortName: 'ALB',
    category: 'Networking',
    color: '#fb7185',
    supportsSecurityGroups: true,
    defaultConfig: {
      loadBalancerType: 'Application (ALB)', listenerProtocol: 'HTTP', listenerPort: 80, certificateId: '', defaultTargetGroupId: '', apiPathPattern: '/api/*', apiTargetGroupId: '',
      scheme: 'internet-facing',
      lcuEstimate: 2,
      dataProcessedGb: 100,
      /** Extra subnet node IDs the load balancer has nodes in, in addition to the subnet it sits in. */
      subnetIds: [],
    },
    calculateMonthlyCost: (cfg, rates) => {
      const scheme = String(cfg.scheme || 'internet-facing');
      const lcuEstimate = Math.max(0, Number(cfg.lcuEstimate ?? 2));
      const dataProcessedGb = Math.max(0, Number(cfg.dataProcessedGb || 0));
      // AWS bills one processed-bytes LCU per GB per hour (Layer 7).
      const byteLcus = Math.ceil(dataProcessedGb / HOURS_PER_MONTH);
      const lcus = Math.max(lcuEstimate, byteLcus);
      const hourly = fallbackRate(rates.alb?.hourly, BUILTIN_REGION_RATES.alb.hourly);
      const lcuRate = fallbackRate(rates.alb?.lcuHourly, BUILTIN_REGION_RATES.alb.lcuHourly);
      return estimate([
        {
          label: `${scheme} ALB (${HOURS_PER_MONTH} hrs × ${rateLabel(hourly)}/hr)`,
          amount: HOURS_PER_MONTH * hourly,
        },
        {
          label: `ALB Capacity Units (${lcus} LCU × ${HOURS_PER_MONTH} hrs × ${rateLabel(lcuRate)}/LCU-hr; ${dataProcessedGb} GB/mo)`,
          amount: lcus * HOURS_PER_MONTH * lcuRate,
        },
      ]);
    },
    getSpecSummary: (cfg) =>
      `${cfg.scheme} • ${cfg.lcuEstimate || 0} LCU • ${cfg.dataProcessedGb || 0} GB/mo`,
  },

  vpce: {
    type: 'vpce',
    name: 'VPC Endpoint',
    shortName: 'VPCE',
    category: 'Networking',
    color: '#14b8a6',
    supportsSecurityGroups: true,
    defaultConfig: {
      endpointType: 'Gateway (S3/DynamoDB)',
      targetService: 's3',
      /** Route table IDs a Gateway endpoint adds its prefix-list route to. */
      associatedRouteTableIds: [],
      azCount: 2,
      dataProcessedGb: 100,
    },
    calculateMonthlyCost: (cfg, rates) => {
      const endpointType = String(cfg.endpointType || 'Gateway (S3/DynamoDB)');
      if (!endpointType.startsWith('Interface')) {
        return estimate([{ label: `Gateway endpoint for ${cfg.targetService || 's3'} (no AWS charge)`, amount: 0 }]);
      }

      const azCount = Math.max(1, Number(cfg.azCount || 1));
      const gb = Math.max(0, Number(cfg.dataProcessedGb || 0));
      const hourly = fallbackRate(rates.vpce?.interfaceHourly, BUILTIN_REGION_RATES.vpce.interfaceHourly);
      const perGb = fallbackRate(rates.vpce?.interfaceDataGb, BUILTIN_REGION_RATES.vpce.interfaceDataGb);
      return estimate([
        {
          label: `PrivateLink interface (${azCount} AZ × ${HOURS_PER_MONTH} hrs × ${rateLabel(hourly)}/hr)`,
          amount: azCount * HOURS_PER_MONTH * hourly,
        },
        {
          label: `Endpoint data processed (${gb} GB × ${rateLabel(perGb)}/GB)`,
          amount: gb * perGb,
        },
      ]);
    },
    getSpecSummary: (cfg) => `${cfg.endpointType} • ${cfg.targetService}`,
  },

  cloudfront: {
    type: 'cloudfront',
    name: 'Amazon CloudFront',
    shortName: 'CloudFront',
    category: 'Integration & Edge',
    color: '#a855f7',
    defaultConfig: {
      dataTransferOutGb: 500,
      requestsMillions: 10,
      wafEnabled: false,
      viewerProtocolPolicy: 'allow-all',
      oacEnabled: false,
    },
    calculateMonthlyCost: (cfg, rates) => {
      const gb = Math.max(0, Number(cfg.dataTransferOutGb || 0) - 1000); // 1 TB free tier
      const requests = Math.max(0, Number(cfg.requestsMillions || 0) - 10);
      const transferRate = fallbackRate(rates.cloudfront?.dataTransferOutGb, BUILTIN_REGION_RATES.cloudfront.dataTransferOutGb);
      const requestRate = fallbackRate(rates.cloudfront?.requests, BUILTIN_REGION_RATES.cloudfront.requests);
      return estimate([
        {
          label: `Data transfer out (${gb} GB after 1 TB free tier × ${rateLabel(transferRate)}/GB)`,
          amount: gb * transferRate,
        },
        {
          label: `HTTPS requests (${requests.toFixed(2)}M after 10M free tier × ${rateLabel(requestRate)}/1M)`,
          amount: requests * requestRate,
        },
        { label: 'AWS WAF (fixed estimate)', amount: cfg.wafEnabled ? 6 : 0 },
      ]);
    },
    getSpecSummary: (cfg) => `${cfg.dataTransferOutGb} GB out • ${cfg.requestsMillions}M req`,
  },

  ec2: {
    type: 'ec2',
    name: 'Amazon EC2',
    shortName: 'EC2',
    category: 'Compute',
    color: '#f97316',
    supportsSecurityGroups: true,
    defaultConfig: {
      instanceType: 't3.medium',
      architecture: 'x86_64',
      purchasingOption: 'On-Demand',
      count: 2,
      os: 'Linux',
      rootVolumeGb: 30,
      internetEgressGb: 0,
      publicIp: false,
      osPatchingOwner: 'Not set',
      guestFirewallOwner: 'Not set',
      hypervisorOwner: 'Not set',
      physicalSecurityOwner: 'Not set',
    },
    calculateMonthlyCost: (cfg, rates) => {
      const instanceType = effectiveInstanceType(cfg);
      const architecture = String(cfg.architecture || 'x86_64');
      const purchasingOption = String(cfg.purchasingOption || 'On-Demand');
      const count = Math.max(0, Number(cfg.count || 1));
      const rootVolumeGb = Math.max(0, Number(cfg.rootVolumeGb ?? 30));
      const internetEgressGb = Math.max(0, Number(cfg.internetEgressGb || 0));
      const billableEgressGb = Math.max(0, internetEgressGb - 100);

      const baseRate = fallbackRate(
        rates.ec2?.[instanceType],
        BUILTIN_REGION_RATES.ec2[instanceType] ?? familyHourlyRate(instanceType) ?? BUILTIN_REGION_RATES.ec2['t3.medium']
      );
      const model = String(cfg.purchasingModel ?? 'Not set');
      const modelActive = model !== 'Not set' && model in PURCHASING_MODELS;
      const computeRate = modelActive
        ? baseRate * PURCHASING_MODELS[model].multiplier
        : purchasingOption === '1-Yr Savings Plan (-28%)' ? baseRate * 0.72 : baseRate;
      const ebsRate = fallbackRate(rates.ebs?.gp3Gb, BUILTIN_REGION_RATES.ebs.gp3Gb);

      return estimate([
        {
          label: `${count}× ${instanceType} (${architecture}, ${cfg.os || 'Linux'}, ${modelActive ? model : purchasingOption}) × ${HOURS_PER_MONTH} hrs × ${rateLabel(computeRate)}/hr`,
          amount: count * HOURS_PER_MONTH * computeRate,
        },
        {
          label: `Root EBS gp3 (${count} × ${rootVolumeGb} GB × ${rateLabel(ebsRate)}/GB-mo)`,
          amount: count * rootVolumeGb * ebsRate,
        },
        {
          label: `Internet egress (${billableEgressGb} GB after 100 GB free × $0.0900/GB)`,
          amount: billableEgressGb * 0.09,
        },
      ]);
    },
    getSpecSummary: (cfg) => {
      const arch = String(cfg.architecture || 'x86_64') === 'arm64' ? 'arm64' : 'x86_64';
      const model = String(cfg.purchasingModel ?? 'Not set');
      const purchase =
        model !== 'Not set'
          ? model.replace(/ \(.*\)$/, '')
          : String(cfg.purchasingOption || 'On-Demand').startsWith('1-Yr') ? '1yr SP' : 'On-Demand';
      return `${cfg.count || 1}x ${effectiveInstanceType(cfg)} ${arch} (${purchase}) • ${cfg.rootVolumeGb ?? 30}GB root`;
    },
  },

  'nat-gateway': {
    type: 'nat-gateway',
    name: 'NAT Gateway',
    shortName: 'NAT',
    category: 'Networking',
    color: '#d946ef',
    defaultConfig: {
      dataProcessedGb: 100,
      acknowledgeSingleAzNatTradeoff: false,
    },
    calculateMonthlyCost: (cfg, rates) => {
      const gb = Math.max(0, Number(cfg.dataProcessedGb || 0));
      const hourly = fallbackRate(rates.vpc?.natGatewayHourly, BUILTIN_REGION_RATES.vpc.natGatewayHourly);
      const perGb = fallbackRate(rates.vpc?.natGatewayDataGb, BUILTIN_REGION_RATES.vpc.natGatewayDataGb);
      return estimate([
        { label: `NAT Gateway (${HOURS_PER_MONTH} hrs × ${rateLabel(hourly)}/hr)`, amount: HOURS_PER_MONTH * hourly },
        { label: `NAT data processed (${gb} GB × ${rateLabel(perGb)}/GB)`, amount: gb * perGb },
      ]);
    },
    getSpecSummary: (cfg) => `Zonal egress • ${cfg.dataProcessedGb ?? 0} GB/mo processed`,
  },

  asg: {
    type: 'asg',
    name: 'EC2 Auto Scaling Group',
    shortName: 'ASG',
    category: 'Compute',
    color: '#ea580c',
    supportsSecurityGroups: true,
    defaultConfig: {
      targetGroupId: '', healthCheckType: 'EC2', targetTrackingEnabled: false, targetCpuPercent: 50, scheduledScalingEnabled: false, scheduledRecurrence: '', scheduledMinCapacity: 2,
      instanceType: 't3.medium',
      architecture: 'x86_64',
      minCapacity: 2,
      desiredCapacity: 2,
      maxCapacity: 4,
      rootVolumeGb: 30,
      /** Extra subnet node IDs the group spans, in addition to the subnet it sits in. */
      subnetIds: [],
      osPatchingOwner: 'Not set',
      guestFirewallOwner: 'Not set',
      hypervisorOwner: 'Not set',
      physicalSecurityOwner: 'Not set',
    },
    calculateMonthlyCost: (cfg, rates) => {
      const instanceType = String(cfg.instanceType || 't3.medium');
      const desired = Math.max(0, Number(cfg.desiredCapacity ?? cfg.minCapacity ?? 2));
      const rootVolumeGb = Math.max(0, Number(cfg.rootVolumeGb ?? 30));
      const rate = fallbackRate(
        rates.ec2?.[instanceType],
        BUILTIN_REGION_RATES.ec2[instanceType] ?? BUILTIN_REGION_RATES.ec2['t3.medium']
      );
      const ebsRate = fallbackRate(rates.ebs?.gp3Gb, BUILTIN_REGION_RATES.ebs.gp3Gb);
      return estimate([
        {
          label: `${desired}× ${instanceType} (desired capacity) × ${HOURS_PER_MONTH} hrs × ${rateLabel(rate)}/hr`,
          amount: desired * HOURS_PER_MONTH * rate,
        },
        {
          label: `Root EBS gp3 (${desired} × ${rootVolumeGb} GB × ${rateLabel(ebsRate)}/GB-mo)`,
          amount: desired * rootVolumeGb * ebsRate,
        },
      ]);
    },
    getSpecSummary: (cfg) =>
      `${cfg.minCapacity ?? 0}/${cfg.desiredCapacity ?? 0}/${cfg.maxCapacity ?? 0} min/desired/max • ${cfg.instanceType}`,
  },

  efs: {
    type: 'efs',
    name: 'Amazon EFS',
    shortName: 'EFS',
    category: 'Storage',
    color: '#16a34a',
    supportsSecurityGroups: true,
    defaultConfig: {
      storageGb: 50,
      /** Subnet node IDs that host a mount target. */
      subnetIds: [],
    },
    calculateMonthlyCost: (cfg, rates) => {
      const gb = Math.max(0, Number(cfg.storageGb || 0));
      const rate = fallbackRate(rates.efs?.standardGb, BUILTIN_REGION_RATES.efs.standardGb);
      return estimate([{ label: `EFS Standard (${gb} GB × ${rateLabel(rate)}/GB-mo)`, amount: gb * rate }]);
    },
    getSpecSummary: (cfg) =>
      `Standard • ${cfg.storageGb ?? 0} GB • ${Array.isArray(cfg.subnetIds) ? cfg.subnetIds.length : 0} extra mount target(s)`,
  },

  client: {
    type: 'client',
    name: 'Client Application',
    shortName: 'Client',
    category: 'Integration & Edge',
    color: '#64748b',
    defaultConfig: { platform: 'Web + Mobile SPA' },
    calculateMonthlyCost: () => estimate([{ label: 'Client application (runs on user devices, no AWS charge)', amount: 0 }]),
    getSpecSummary: (cfg) => String(cfg.platform || 'Client'),
  },

  'iam-user': {
    type: 'iam-user',
    name: 'IAM User',
    shortName: 'IAM User',
    category: 'Security & Identity',
    color: '#dc2626',
    defaultConfig: {
      groupId: '', hasStaticAccessKeys: true, policy: 'AdministratorAccess' },
    calculateMonthlyCost: () => estimate([{ label: 'IAM (no AWS charge)', amount: 0 }]),
    getSpecSummary: (cfg) => `${cfg.hasStaticAccessKeys ? 'Static access keys' : 'No access keys'} • ${cfg.policy}`,
  },

  'iam-role': {
    type: 'iam-role',
    name: 'IAM Role',
    shortName: 'Role',
    category: 'Security & Identity',
    color: '#16a34a',
    defaultConfig: { roleType: 'Web Identity (Cognito)', policy: 'Scoped: user-prefixed S3 read/write' },
    calculateMonthlyCost: () => estimate([{ label: 'IAM role + STS temporary credentials (no AWS charge)', amount: 0 }]),
    getSpecSummary: (cfg) => `${cfg.roleType} • ${cfg.policy}`,
  },

  'cognito-user-pool': {
    type: 'cognito-user-pool',
    name: 'Cognito User Pool',
    shortName: 'User Pool',
    category: 'Security & Identity',
    color: '#e11d48',
    defaultConfig: { monthlyActiveUsers: 5000, mfaRequired: false },
    calculateMonthlyCost: (cfg) => {
      const billable = Math.max(0, Number(cfg.monthlyActiveUsers || 0) - 10000);
      return estimate([{ label: `Monthly active users (${billable.toLocaleString('en-US')} after 10,000 free × $0.0150)`, amount: billable * 0.015 }]);
    },
    getSpecSummary: (cfg) => `${Number(cfg.monthlyActiveUsers || 0).toLocaleString('en-US')} MAU • authentication → JWTs`,
  },

  'cognito-identity-pool': {
    type: 'cognito-identity-pool',
    name: 'Cognito Identity Pool',
    shortName: 'Identity Pool',
    category: 'Security & Identity',
    color: '#f43f5e',
    defaultConfig: { allowUnauthenticated: false },
    calculateMonthlyCost: () => estimate([{ label: 'Cognito Identity Pool (no charge; STS credentials are free)', amount: 0 }]),
    getSpecSummary: (cfg) => `${cfg.allowUnauthenticated ? 'Unauthenticated allowed' : 'Authenticated only'} • JWT → STS credentials`,
  },

  waf: {
    type: 'waf',
    name: 'AWS WAF Web ACL',
    shortName: 'WAF',
    category: 'Security & Identity',
    color: '#ea580c',
    defaultConfig: {
      sqliManagedRules: false, customStringMatchBlock: false, managedRuleGroups: 2, rateBasedRule: true, requestsMillions: 10 },
    calculateMonthlyCost: (cfg) => {
      const rules = Math.max(0, Number(cfg.managedRuleGroups || 0)) + (cfg.rateBasedRule ? 1 : 0);
      const requests = Math.max(0, Number(cfg.requestsMillions || 0));
      return estimate([
        { label: 'Web ACL ($5.00/month)', amount: 5 },
        { label: `Rules / rule groups (${rules} × $1.00/month)`, amount: rules },
        { label: `Requests inspected (${requests}M × $0.60/1M)`, amount: requests * 0.6 },
      ]);
    },
    getSpecSummary: (cfg) =>
      `${cfg.managedRuleGroups ?? 0} managed groups${cfg.rateBasedRule ? ' + rate limit' : ''} • ${cfg.requestsMillions ?? 0}M req`,
  },

  'secrets-manager': {
    type: 'secrets-manager',
    name: 'AWS Secrets Manager',
    shortName: 'Secrets',
    category: 'Security & Identity',
    color: '#7c3aed',
    defaultConfig: { secretCount: 1, autoRotation: true, rotationDays: 30 },
    calculateMonthlyCost: (cfg) => {
      const secrets = Math.max(0, Number(cfg.secretCount || 0));
      return estimate([{ label: `Secrets (${secrets} × $0.40/month)`, amount: secrets * 0.4 }]);
    },
    getSpecSummary: (cfg) =>
      `${cfg.secretCount ?? 1} secret(s) • ${cfg.autoRotation ? `rotates every ${cfg.rotationDays ?? 30}d` : 'no rotation'}`,
  },

  kms: {
    type: 'kms',
    name: 'AWS KMS Key',
    shortName: 'KMS',
    category: 'Security & Identity',
    color: '#0d9488',
    defaultConfig: { keyType: 'Customer managed (CMK)', keyRotation: true },
    calculateMonthlyCost: (cfg) =>
      estimate([
        {
          label: String(cfg.keyType || '').startsWith('AWS managed') ? 'AWS managed key (no monthly charge)' : 'Customer managed key ($1.00/month)',
          amount: String(cfg.keyType || '').startsWith('AWS managed') ? 0 : 1,
        },
      ]),
    getSpecSummary: (cfg) => `${cfg.keyType}${cfg.keyRotation ? ' • annual rotation' : ''}`,
  },

  api: {
    type: 'api',
    name: 'API / Ingestion Service',
    shortName: 'API',
    category: 'Integration & Edge',
    color: '#0ea5e9',
    defaultConfig: {
      avgLatencyMs: 250,
      requestsMillions: 5,
      synchronous: true,
    },
    calculateMonthlyCost: (cfg) => {
      const requests = Math.max(0, Number(cfg.requestsMillions || 0));
      return estimate([
        {
          label: `API requests (${requests.toFixed(2)}M × $1.00/1M)`,
          amount: requests * 1,
        },
      ]);
    },
    getSpecSummary: (cfg) =>
      `${cfg.synchronous === true ? 'Synchronous' : 'Asynchronous'} • ${cfg.avgLatencyMs ?? 0}ms avg • ${cfg.requestsMillions ?? 0}M req/mo`,
  },

  worker: {
    type: 'worker',
    name: 'Compute Worker',
    shortName: 'Worker',
    category: 'Compute',
    color: '#f59e0b',
    defaultConfig: {
      instanceType: 't3.medium',
      count: 2,
      avgProcessingSec: 12,
      synchronous: true,
    },
    calculateMonthlyCost: (cfg, rates) => {
      const instanceType = String(cfg.instanceType || 't3.medium');
      const count = Math.max(0, Number(cfg.count || 1));
      const rate = fallbackRate(
        rates.ec2?.[instanceType],
        BUILTIN_REGION_RATES.ec2[instanceType] ?? BUILTIN_REGION_RATES.ec2['t3.medium']
      );
      return estimate([
        {
          label: `${count}× ${instanceType} worker × ${HOURS_PER_MONTH} hrs × ${rateLabel(rate)}/hr`,
          amount: count * HOURS_PER_MONTH * rate,
        },
      ]);
    },
    getSpecSummary: (cfg) =>
      `${cfg.avgProcessingSec ?? 0}s processing • ${cfg.synchronous === true ? 'sync' : 'async'} • ${cfg.count ?? 1}× ${cfg.instanceType ?? 't3.medium'}`,
  },

  lambda: {
    type: 'lambda',
    name: 'AWS Lambda',
    shortName: 'Lambda',
    category: 'Compute',
    color: '#fb923c',
    supportsSecurityGroups: true,
    defaultConfig: {
      architecture: 'x86_64',
      memoryMb: 512,
      ephemeralStorageMb: 512,
      requestsMillions: 5,
      avgDurationMs: 120,
      idempotencyEnabled: false,
    },
    calculateMonthlyCost: (cfg, rates) => {
      const architecture = String(cfg.architecture || 'x86_64');
      const requests = Math.max(0, Number(cfg.requestsMillions || 0)) * 1_000_000;
      const billableRequests = Math.max(0, requests - 1_000_000);
      const memoryGb = Math.max(0.128, Number(cfg.memoryMb || 128) / 1024);
      const avgDurationSec = Math.max(0, Number(cfg.avgDurationMs || 0)) / 1000;
      const ephemeralStorageMb = Math.min(10240, Math.max(512, Number(cfg.ephemeralStorageMb ?? 512)));
      const extraEphemeralGb = Math.max(0, (ephemeralStorageMb - 512) / 1024);

      const gbSeconds = requests * avgDurationSec * memoryGb;
      const billableGbSeconds = Math.max(0, gbSeconds - 400_000);
      const ephemeralGbSeconds = requests * avgDurationSec * extraEphemeralGb;

      const requestRate = fallbackRate(rates.lambda?.requests, BUILTIN_REGION_RATES.lambda.requests);
      const baseDurationRate = fallbackRate(rates.lambda?.gbSeconds, BUILTIN_REGION_RATES.lambda.gbSeconds);
      const durationRate = architecture === 'arm64' ? baseDurationRate * 0.8 : baseDurationRate;
      const ephemeralRate = fallbackRate(
        rates.lambda?.ephemeralStorageGbSecond,
        BUILTIN_REGION_RATES.lambda.ephemeralStorageGbSecond ?? 0.0000000309
      );

      return estimate([
        {
          label: `Requests (${(billableRequests / 1_000_000).toFixed(2)}M after 1M free tier × ${rateLabel(requestRate)}/1M)`,
          amount: (billableRequests / 1_000_000) * requestRate,
        },
        {
          label: `Compute ${architecture === 'arm64' ? '(arm64, -20%) ' : ''}(${Math.round(billableGbSeconds).toLocaleString('en-US')} GB-s after 400K free GB-s × ${rateLabel(durationRate)}/GB-s)`,
          amount: billableGbSeconds * durationRate,
        },
        {
          label: `Ephemeral storage (${ephemeralStorageMb} MB, ${Math.round(ephemeralGbSeconds).toLocaleString('en-US')} GB-s extra × ${rateLabel(ephemeralRate)}/GB-s)`,
          amount: ephemeralGbSeconds * ephemeralRate,
        },
      ]);
    },
    getSpecSummary: (cfg) => {
      const arch = String(cfg.architecture || 'x86_64') === 'arm64' ? 'arm64' : 'x86_64';
      return `${cfg.memoryMb}MB ${arch} • ${cfg.ephemeralStorageMb ?? 512}MB eph • ${cfg.requestsMillions}M req/mo`;
    },
  },

  rds: {
    type: 'rds',
    name: 'Amazon RDS',
    shortName: 'RDS',
    category: 'Database',
    color: '#3b82f6',
    supportsSecurityGroups: true,
    defaultConfig: {
      kmsKeyId: '',
      engine: 'PostgreSQL',
      instanceClass: 'db.t4g.medium',
      deploymentOption: 'Single-AZ',
      storageType: 'gp3',
      storageGb: 100,
      backupRetentionGb: 100,
      publiclyAccessible: false,
      encryptedAtRest: true,
      /** Extra subnet node IDs in the DB subnet group, in addition to the subnet it sits in. */
      subnetIds: [],
    },
    calculateMonthlyCost: (cfg, rates) => {
      const engine = String(cfg.engine || 'PostgreSQL').toLowerCase();
      const engineKey: 'postgresql' | 'mysql' =
        engine === 'mysql' || engine === 'mariadb' ? 'mysql' : 'postgresql';
      const legacyDeployment =
        cfg.deploymentOption ??
        (cfg.multiAz ? 'Multi-AZ DB Instance (2x)' : 'Single-AZ');
      const deploymentOption = String(legacyDeployment || 'Single-AZ');
      const deploymentMultiplier =
        deploymentOption === 'Multi-AZ DB Cluster (3x)' ? 3 : deploymentOption === 'Multi-AZ DB Instance (2x)' ? 2 : 1;
      const rateDeployment = deploymentMultiplier === 1 ? 'singleAz' : 'multiAz';
      const storageType = String(cfg.storageType || 'gp3');
      const instanceClass = String(cfg.instanceClass || 'db.t4g.medium');
      const storageGb = Math.max(0, Number(cfg.storageGb ?? 100));
      const backupRetentionGb = Math.max(0, Number(cfg.backupRetentionGb ?? storageGb));
      const billableBackupGb = Math.max(0, backupRetentionGb - storageGb);

      const defaults = BUILTIN_REGION_RATES.rds.engines[engineKey];
      const engineRates: RdsEngineRates = rates.rds?.engines?.[engineKey] ?? defaults;
      const baseInstanceRate = fallbackRate(
        engineRates[rateDeployment]?.[instanceClass] ?? engineRates.singleAz?.[instanceClass],
        defaults[rateDeployment][instanceClass] ?? defaults.singleAz[instanceClass] ?? defaults.singleAz['db.t4g.medium']
      );
      const instanceRate = deploymentMultiplier === 3 ? baseInstanceRate * 1.5 : baseInstanceRate;

      const baseStorageRate = fallbackRate(engineRates.storage?.singleAz, defaults.storage.singleAz);
      const storageRatePerGb =
        storageType === 'io2'
          ? 0.125 * deploymentMultiplier
          : baseStorageRate * deploymentMultiplier;

      return estimate([
        {
          label: `${instanceClass} ${deploymentOption} (${engineKey}) × ${HOURS_PER_MONTH} hrs × ${rateLabel(instanceRate)}/hr`,
          amount: instanceRate * HOURS_PER_MONTH,
        },
        {
          label: `${storageGb} GB ${storageType} storage (${deploymentOption}) × ${rateLabel(storageRatePerGb)}/GB-mo`,
          amount: storageGb * storageRatePerGb,
        },
        {
          label: `Backup storage (${billableBackupGb} GB above 100% of allocated × $0.0950/GB-mo)`,
          amount: billableBackupGb * 0.095,
        },
      ]);
    },
    getSpecSummary: (cfg) => {
      const deployment =
        cfg.deploymentOption ??
        (cfg.multiAz ? 'Multi-AZ DB Instance (2x)' : 'Single-AZ');
      return `${cfg.engine} • ${cfg.instanceClass} • ${deployment} • ${cfg.storageType || 'gp3'} ${cfg.storageGb ?? 0}GB`;
    },
  },

  aurora: {
    type: 'aurora',
    name: 'Amazon Aurora',
    shortName: 'Aurora',
    category: 'Database',
    color: '#2563eb',
    supportsSecurityGroups: true,
    defaultConfig: {
      engine: 'aurora-mysql',
      instanceClass: 'db.r6g.large',
      multiAz: false,
      readReplicas: 0,
      storageGb: 100,
      encryptedAtRest: true,
    },
    calculateMonthlyCost: (cfg) => {
      const instances = 1 + Math.max(0, Math.floor(Number(cfg.readReplicas || 0)));
      const rate = String(cfg.instanceClass || '') === 'db.t4g.medium' ? 0.073 : String(cfg.instanceClass || '') === 'db.r6g.xlarge' ? 0.52 : 0.26;
      const storageGb = Math.max(0, Number(cfg.storageGb || 0));
      return estimate([
        { label: `${instances}× ${cfg.instanceClass || 'db.r6g.large'} (writer + replicas) × ${HOURS_PER_MONTH} hrs × ${rateLabel(rate)}/hr`, amount: instances * rate * HOURS_PER_MONTH },
        { label: `${storageGb} GB cluster storage × $0.10/GB-mo`, amount: storageGb * 0.1 },
      ]);
    },
    getSpecSummary: (cfg) =>
      `${cfg.engine} • ${cfg.instanceClass} • ${cfg.multiAz ? 'Multi-AZ' : 'Single-AZ'} • ${cfg.readReplicas ?? 0} replica(s)`,
  },

  dms: {
    type: 'dms',
    name: 'AWS DMS Replication Instance',
    shortName: 'DMS',
    category: 'Database',
    color: '#0891b2',
    supportsSecurityGroups: true,
    defaultConfig: {
      instanceClass: 'dms.t3.medium',
      replicationType: 'full-load',
      cdcEnabled: false,
      sourceEndpoint: false,
      targetEndpoint: false,
      allocatedStorageGb: 50,
    },
    calculateMonthlyCost: (cfg) => {
      const rate = String(cfg.instanceClass || '') === 'dms.r5.large' ? 0.231 : String(cfg.instanceClass || '') === 'dms.c5.large' ? 0.154 : 0.078;
      const storageGb = Math.max(0, Number(cfg.allocatedStorageGb || 0));
      return estimate([
        { label: `${cfg.instanceClass || 'dms.t3.medium'} × ${HOURS_PER_MONTH} hrs × ${rateLabel(rate)}/hr`, amount: rate * HOURS_PER_MONTH },
        { label: `${storageGb} GB replication storage × $0.115/GB-mo`, amount: storageGb * 0.115 },
      ]);
    },
    getSpecSummary: (cfg) => `${cfg.instanceClass} • ${cfg.replicationType}${cfg.cdcEnabled ? ' + CDC' : ''}`,
  },

  dynamodb: {
    type: 'dynamodb',
    name: 'Amazon DynamoDB',
    shortName: 'DynamoDB',
    category: 'Database',
    color: '#2563eb',
    defaultConfig: {
      capacityMode: 'On-Demand',
      writeRequestsMillions: 5,
      readRequestsMillions: 25,
      storageGb: 25,
    },
    calculateMonthlyCost: (cfg, rates) => {
      const writes = Math.max(0, Number(cfg.writeRequestsMillions || 0));
      const reads = Math.max(0, Number(cfg.readRequestsMillions || 0));
      const storage = Math.max(0, Number(cfg.storageGb || 0) - 25); // first 25 GB free
      const wruRate = fallbackRate(rates.dynamodb?.wru, BUILTIN_REGION_RATES.dynamodb.wru);
      const rruRate = fallbackRate(rates.dynamodb?.rru, BUILTIN_REGION_RATES.dynamodb.rru);
      const storageRate = fallbackRate(rates.dynamodb?.storageGb, BUILTIN_REGION_RATES.dynamodb.storageGb);
      return estimate([
        {
          label: `Write request units (${writes.toFixed(2)}M × ${rateLabel(wruRate)}/1M)`,
          amount: writes * wruRate,
        },
        {
          label: `Read request units (${reads.toFixed(2)}M × ${rateLabel(rruRate)}/1M)`,
          amount: reads * rruRate,
        },
        {
          label: `Storage (${storage} GB after 25 GB free tier × ${rateLabel(storageRate)}/GB-mo)`,
          amount: storage * storageRate,
        },
      ]);
    },
    getSpecSummary: (cfg) => `${cfg.capacityMode} • ${cfg.readRequestsMillions}M RRU / ${cfg.writeRequestsMillions}M WRU`,
  },

  elasticache: {
    type: 'elasticache',
    name: 'Amazon ElastiCache',
    shortName: 'ElastiCache',
    category: 'Database',
    color: '#6366f1',
    supportsSecurityGroups: true,
    defaultConfig: {
      engine: 'Valkey / Redis',
      nodeType: 'cache.t4g.micro',
      numNodes: 2,
      multiAz: false,
      automaticFailover: false,
    },
    calculateMonthlyCost: (cfg, rates) => {
      const nodeType = String(cfg.nodeType || 'cache.t4g.micro');
      const nodes = Math.max(0, Number(cfg.numNodes || 1));
      const rate = fallbackRate(
        rates.elasticache?.[nodeType],
        BUILTIN_REGION_RATES.elasticache[nodeType] ?? BUILTIN_REGION_RATES.elasticache['cache.t4g.micro']
      );
      return estimate([
        {
          label: `${nodes}× ${nodeType} × ${HOURS_PER_MONTH} hrs × ${rateLabel(rate)}/hr`,
          amount: nodes * HOURS_PER_MONTH * rate,
        },
      ]);
    },
    getSpecSummary: (cfg) => `${cfg.engine} • ${cfg.numNodes}x ${cfg.nodeType}`,
  },

  ebs: {
    type: 'ebs',
    name: 'Amazon EBS',
    shortName: 'EBS',
    category: 'Storage',
    color: '#10b981',
    defaultConfig: {
      encrypted: false, kmsKeyId: '',
      volumeType: 'gp3',
      sizeGb: 100,
      iops: 3000,
      throughputMbps: 125,
      deleteOnTermination: true,
    },
    calculateMonthlyCost: (cfg, rates) => {
      const volumeType = String(cfg.volumeType || 'gp3');
      const sizeGb = Math.max(0, Number(cfg.sizeGb || 0));
      const iops = Math.max(0, Number(cfg.iops ?? 3000));
      const throughputMbps = Math.max(0, Number(cfg.throughputMbps ?? 125));
      const extraIops = volumeType === 'gp3' ? Math.max(0, iops - 3000) : Math.max(0, iops);
      const extraThroughput = volumeType === 'gp3' ? Math.max(0, throughputMbps - 125) : 0;

      const gbRate = fallbackRate(rates.ebs?.gp3Gb, BUILTIN_REGION_RATES.ebs.gp3Gb);
      const iopsRate = fallbackRate(rates.ebs?.gp3Iops, BUILTIN_REGION_RATES.ebs.gp3Iops);
      const throughputRate = fallbackRate(
        rates.ebs?.gp3ThroughputMbps,
        BUILTIN_REGION_RATES.ebs.gp3ThroughputMbps ?? 0.04
      );

      return estimate([
        {
          label: `${volumeType} storage (${sizeGb} GB × ${rateLabel(gbRate)}/GB-mo)`,
          amount: sizeGb * gbRate,
        },
        {
          label: `Provisioned IOPS (${extraIops}${volumeType === 'gp3' ? ' above 3,000 free' : ''} × ${rateLabel(iopsRate)}/IOPS-mo)`,
          amount: extraIops * iopsRate,
        },
        {
          label: `Provisioned throughput (${extraThroughput} MB/s above 125 free × ${rateLabel(throughputRate)}/MBps-mo)`,
          amount: extraThroughput * throughputRate,
        },
      ]);
    },
    getSpecSummary: (cfg) =>
      `${String(cfg.volumeType || 'gp3').toUpperCase()} • ${cfg.sizeGb || 0} GB • ${cfg.iops ?? 3000} IOPS • ${cfg.throughputMbps ?? 125} MB/s`,
  },

  'ebs-snapshot': {
    type: 'ebs-snapshot',
    name: 'EBS Snapshot',
    shortName: 'Snapshot',
    category: 'Storage',
    color: '#059669',
    defaultConfig: { storageGb: 100 },
    calculateMonthlyCost: (cfg) => {
      const gb = Math.max(0, Number(cfg.storageGb || 0));
      return estimate([{ label: `EBS snapshot (${gb} GB × $0.0500/GB-mo, stored in S3, regional)`, amount: gb * 0.05 }]);
    },
    getSpecSummary: (cfg) => `Regional backup • ${cfg.storageGb ?? 0} GB • restorable in any AZ`,
  },

  'instance-store': {
    type: 'instance-store',
    name: 'Instance Store',
    shortName: 'Inst. Store',
    category: 'Storage',
    color: '#b45309',
    defaultConfig: { sizeGb: 150, deviceType: 'NVMe SSD' },
    calculateMonthlyCost: () => estimate([{ label: 'Instance Store (included in the EC2 price, data is ephemeral)', amount: 0 }]),
    getSpecSummary: (cfg) => `${cfg.deviceType || 'NVMe SSD'} • ${cfg.sizeGb ?? 0} GB • ephemeral`,
  },

  s3: {
    type: 's3',
    name: 'Amazon S3',
    shortName: 'S3',
    category: 'Storage',
    color: '#22c55e',
    defaultConfig: {
      kmsKeyId: '',
      storageClass: 'Standard',
      storageGb: 500,
      putRequestsThousands: 100,
      getRequestsThousands: 500,
      internetEgressGb: 0,
      publicAccessBlock: true,
      bucketPolicy: 'None',
      encryption: 'SSE-S3',
      bucketRegion: S3_PROJECT_REGION,
      versioning: 'Disabled',
      staticWebsiteHosting: false,
      /** Node id of the bucket this one replicates to (Cross-Region Replication); empty means none. */
      replicationDestinationId: '',
      lifecycleRules: [],
    },
    calculateMonthlyCost: (cfg, rates) => {
      const storageClass = String(cfg.storageClass || 'Standard');
      const isIa = storageClass === 'Standard-IA';
      const storageRate = fallbackRate(
        isIa ? rates.s3?.standardIa : rates.s3?.standard,
        isIa ? BUILTIN_REGION_RATES.s3.standardIa : BUILTIN_REGION_RATES.s3.standard
      );
      const putRequestRate = fallbackRate(rates.s3?.putRequests, BUILTIN_REGION_RATES.s3.putRequests);
      const getRequestRate = fallbackRate(
        rates.s3?.getRequests,
        BUILTIN_REGION_RATES.s3.getRequests ?? 0.0004
      );
      const storageGb = Math.max(0, Number(cfg.storageGb || 0));
      const putThousands = Math.max(0, Number(cfg.putRequestsThousands || 0));
      const getThousands = Math.max(0, Number(cfg.getRequestsThousands || 0));
      const internetEgressGb = Math.max(0, Number(cfg.internetEgressGb || 0));
      const billableEgressGb = Math.max(0, internetEgressGb - 100);
      const replicates = String(cfg.replicationDestinationId || '') !== '';
      return estimate([
        {
          label: `${storageClass} storage (${storageGb} GB × ${rateLabel(storageRate)}/GB-mo)`,
          amount: storageGb * storageRate,
        },
        ...(replicates
          ? [{ label: `Replication data transfer (${storageGb} GB × $0.0200/GB inter-region)`, amount: storageGb * 0.02 }]
          : []),
        {
          label: `PUT/COPY/POST requests (${putThousands}K × ${rateLabel(putRequestRate)}/1K)`,
          amount: putThousands * putRequestRate,
        },
        {
          label: `GET/SELECT requests (${getThousands}K × ${rateLabel(getRequestRate)}/1K)`,
          amount: getThousands * getRequestRate,
        },
        {
          label: `Internet egress (${billableEgressGb} GB after 100 GB free × $0.0900/GB)`,
          amount: billableEgressGb * 0.09,
        },
      ]);
    },
    getSpecSummary: (cfg) =>
      `${cfg.storageClass} • ${cfg.storageGb || 0} GB • ${cfg.getRequestsThousands || 0}K GET`,
  },

  sns: {
    type: 'sns',
    name: 'Amazon SNS Topic',
    shortName: 'SNS',
    category: 'Integration & Edge',
    color: '#ef4444',
    defaultConfig: {
      topicType: 'Standard',
      publishesMillions: 5,
    },
    calculateMonthlyCost: (cfg) => {
      const billable = Math.max(0, Number(cfg.publishesMillions || 0) - 1);
      return estimate([
        {
          label: `SNS publishes (${billable.toFixed(2)}M after 1M free tier × $0.50/1M)`,
          amount: billable * 0.5,
        },
      ]);
    },
    getSpecSummary: (cfg) => `${cfg.topicType || 'Standard'} topic • ${cfg.publishesMillions ?? 0}M publishes/mo`,
  },

  'customer-gateway': {
    type: 'customer-gateway',
    name: 'Customer Gateway (On-Prem Router)',
    shortName: 'CGW',
    category: 'Networking',
    color: '#64748b',
    defaultConfig: { onPremCidr: '172.16.0.0/16', publicIp: '203.0.113.10' },
    calculateMonthlyCost: () => estimate([{ label: 'On-prem router (simulated, no AWS charge)', amount: 0 }]),
    getSpecSummary: (cfg) => `${cfg.onPremCidr} • ${cfg.publicIp}`,
  },

  'vpn-gateway': {
    type: 'vpn-gateway',
    name: 'VPN Gateway (VGW / TGW)',
    shortName: 'VPN GW',
    category: 'Networking',
    color: '#0ea5e9',
    defaultConfig: {
      gatewayType: 'Virtual Private Gateway',
      vpnConnected: false,
      ipsecEncrypted: false,
      propagateRoutes: false,
      dataTransferGb: 100,
    },
    calculateMonthlyCost: (cfg) => {
      const items: Array<{ label: string; amount: number }> = [];
      if (cfg.vpnConnected) items.push({ label: `Site-to-Site VPN connection (${HOURS_PER_MONTH} hrs × $0.05/hr)`, amount: HOURS_PER_MONTH * 0.05 });
      if (cfg.gatewayType === 'Transit Gateway') {
        items.push({ label: `Transit Gateway VPC attachment (${HOURS_PER_MONTH} hrs × $0.05/hr)`, amount: HOURS_PER_MONTH * 0.05 });
        items.push({ label: `TGW data processed (${cfg.dataTransferGb ?? 0} GB × $0.02/GB)`, amount: Math.max(0, Number(cfg.dataTransferGb || 0)) * 0.02 });
      }
      return estimate(items.length ? items : [{ label: 'Virtual Private Gateway (no charge until a VPN connection exists)', amount: 0 }]);
    },
    getSpecSummary: (cfg) =>
      `${cfg.gatewayType} • ${cfg.vpnConnected ? 'VPN up' : 'no VPN'}${cfg.ipsecEncrypted ? ' • IPsec' : ''}`,
  },

  cloudwatch: {
    type: 'cloudwatch',
    name: 'Amazon CloudWatch',
    shortName: 'CloudWatch',
    category: 'Integration & Edge',
    color: '#f43f5e',
    defaultConfig: { alarmsEnabled: false, logAggregationEnabled: false, alarmCount: 2, logIngestGb: 10 },
    calculateMonthlyCost: (cfg) => {
      const alarms = cfg.alarmsEnabled ? Math.max(0, Number(cfg.alarmCount || 0)) : 0;
      const logs = cfg.logAggregationEnabled ? Math.max(0, Number(cfg.logIngestGb || 0)) : 0;
      return estimate([
        { label: `Standard alarms (${alarms} × $0.10)`, amount: alarms * 0.1 },
        { label: `Log ingestion (${logs} GB × $0.50/GB)`, amount: logs * 0.5 },
      ]);
    },
    getSpecSummary: (cfg) => `${cfg.alarmsEnabled ? `${cfg.alarmCount ?? 0} alarms` : 'no alarms'} • ${cfg.logAggregationEnabled ? 'logs on' : 'logs off'}`,
  },

  eventbridge: {
    type: 'eventbridge',
    name: 'Amazon EventBridge Bus',
    shortName: 'EventBridge',
    category: 'Integration & Edge',
    color: '#e11d48',
    defaultConfig: { eventsMillions: 5, rules: 1 },
    calculateMonthlyCost: (cfg) => {
      const events = Math.max(0, Number(cfg.eventsMillions || 0));
      return estimate([{ label: `Custom events (${events.toFixed(2)}M × $1.00/1M; rules are free)`, amount: events }]);
    },
    getSpecSummary: (cfg) => `${cfg.rules ?? 1} rule(s) • ${cfg.eventsMillions ?? 0}M events/mo`,
  },

  'step-functions': {
    type: 'step-functions',
    name: 'AWS Step Functions',
    shortName: 'Step Functions',
    category: 'Integration & Edge',
    color: '#d946ef',
    defaultConfig: {
      workflowType: 'STANDARD',
      executionsMillions: 1,
      statesPerExecution: 5,
      avgDurationSec: 2,
      retryPolicyEnabled: false,
      catchFallbackEnabled: false,
    },
    calculateMonthlyCost: (cfg) => {
      const executions = Math.max(0, Number(cfg.executionsMillions || 0));
      if (String(cfg.workflowType) === 'EXPRESS') {
        const gbSeconds = executions * 1_000_000 * Math.max(0, Number(cfg.avgDurationSec || 0)) * 0.064;
        return estimate([
          { label: `Express requests (${executions.toFixed(2)}M × $1.00/1M)`, amount: executions },
          { label: `Express duration (${Math.round(gbSeconds).toLocaleString('en-US')} GB-s × $0.00001667)`, amount: gbSeconds * 0.00001667 },
        ]);
      }
      const transitions = executions * 1_000_000 * Math.max(1, Number(cfg.statesPerExecution || 1));
      const billable = Math.max(0, transitions - 4000);
      return estimate([{ label: `Standard transitions (${transitions.toLocaleString('en-US')} − 4,000 free × $0.025/1K)`, amount: (billable / 1000) * 0.025 }]);
    },
    getSpecSummary: (cfg) =>
      `${cfg.workflowType} • ${cfg.retryPolicyEnabled ? 'Retry' : 'no retry'} • ${cfg.catchFallbackEnabled ? 'Catch' : 'no catch'}`,
  },

  sqs: {
    type: 'sqs',
    name: 'Amazon SQS',
    shortName: 'SQS',
    category: 'Integration & Edge',
    color: '#ec4899',
    defaultConfig: {
      queueType: 'Standard',
      queueRole: 'Primary',
      requestsMillions: 10,
      visibilityTimeoutSec: 30,
      maxReceiveCount: 3,
      dlqId: '',
    },
    calculateMonthlyCost: (cfg) => {
      const billable = Math.max(0, Number(cfg.requestsMillions || 0) - 1);
      const isFifo = cfg.queueType === 'FIFO';
      return estimate([
        {
          label: `${cfg.queueType} queue requests (${billable.toFixed(2)}M after 1M free tier × $${(isFifo ? 0.5 : 0.4).toFixed(2)}/1M)`,
          amount: billable * (isFifo ? 0.5 : 0.4),
        },
      ]);
    },
    getSpecSummary: (cfg) => {
      const role = cfg.queueRole === 'Dead-Letter Queue' ? 'DLQ' : 'Queue';
      const visibility = Number.isFinite(Number(cfg.visibilityTimeoutSec))
        ? Number(cfg.visibilityTimeoutSec)
        : 30;
      const maxReceive = Number.isFinite(Number(cfg.maxReceiveCount)) ? Number(cfg.maxReceiveCount) : 3;
      return `${cfg.queueType || 'Standard'} ${role} • ${visibility}s visibility • maxReceive ${maxReceive}`;
    },
  },

  'route53-resolver-endpoint': {
    type: 'route53-resolver-endpoint',
    name: 'Route 53 Resolver Endpoint',
    shortName: 'R53R',
    category: 'Networking',
    color: '#22c55e',
    supportsSecurityGroups: true,
    defaultConfig: {
      direction: 'inbound',
      vpcId: '',
      subnetIds: [],
      azs: [],
      allowedSourceCidr: '192.168.10.0/24',
      forwardingRules: [],
    },
    calculateMonthlyCost: (cfg) => {
      const azCount = Math.max(2, Array.isArray(cfg.azs) ? cfg.azs.length : (Array.isArray(cfg.subnetIds) ? cfg.subnetIds.length : 2));
      // ~$0.125/hr per ENI (2 AZs => 2 ENIs) + $0.40/million queries (ignored here)
      const hourlyPerEni = 0.125;
      const eniCost = azCount * hourlyPerEni * HOURS_PER_MONTH;
      return estimate([
        { label: `Resolver endpoint ENIs (${azCount} AZ × ${HOURS_PER_MONTH} hrs × ${rateLabel(hourlyPerEni)}/hr)`, amount: eniCost },
        { label: 'DNS queries (estimate, first 1B/mo at $0.40/M)', amount: 0 },
      ]);
    },
    getSpecSummary: (cfg) => {
      const dir = String(cfg.direction || 'inbound');
      const azs = Array.isArray(cfg.azs) ? cfg.azs : [];
      const subs = Array.isArray(cfg.subnetIds) ? cfg.subnetIds : [];
      const placement = azs.length ? azs.join(', ') : subs.length ? subs.join(', ') : 'no AZ placement';
      return `${dir} • ${placement}`;
    },
  },

  nacl: {
    type: 'nacl',
    name: 'Network ACL',
    shortName: 'NACL',
    category: 'Networking',
    color: '#ef4444',
    defaultConfig: {
      attachedSubnetId: '',
      rules: [
        { id: 'nacl-1', direction: 'inbound', protocol: 'TCP/UDP', portRange: '53', cidr: '192.168.10.0/24', action: 'ALLOW', description: 'DNS from on-prem' },
        { id: 'nacl-2', direction: 'outbound', protocol: 'TCP/UDP', portRange: '53', cidr: '192.168.10.0/24', action: 'ALLOW', description: 'DNS to on-prem' },
        { id: 'nacl-3', direction: 'inbound', protocol: 'ALL', portRange: 'ALL', cidr: '0.0.0.0/0', action: 'DENY', description: 'Deny other inbound' },
        { id: 'nacl-4', direction: 'outbound', protocol: 'ALL', portRange: 'ALL', cidr: '0.0.0.0/0', action: 'DENY', description: 'Deny other outbound' },
      ],
    },
    calculateMonthlyCost: () => estimate([{ label: 'Network ACL (no AWS charge)', amount: 0 }]),
    getSpecSummary: (cfg) => {
      const rules = Array.isArray(cfg.rules) ? cfg.rules.length : 0;
      return `${rules} rules • attached: ${cfg.attachedSubnetId || 'none'}`;
    },
  },

  'onprem-host': {
    type: 'onprem-host',
    name: 'On-Prem DNS/App Host',
    shortName: 'Host',
    category: 'Compute',
    color: '#64748b',
    supportsSecurityGroups: false,
    defaultConfig: {
      privateIp: '192.168.10.50',
      services: ['dns-forwarder', 'corp-app'],
      forwardsDnsFor: 'aws.corpgrid.internal',
    },
    calculateMonthlyCost: () => estimate([{ label: 'On-prem host (simulated, no AWS charge)', amount: 0 }]),
    getSpecSummary: (cfg) => {
      const services = Array.isArray(cfg.services) ? cfg.services.join(', ') : '';
      return `${cfg.privateIp || 'no IP'}${services ? ` • ${services}` : ''}`;
    },
  },

  'vpc-peering': {
    type: 'vpc-peering',
    name: 'VPC Peering Connection',
    shortName: 'PCX',
    category: 'Networking',
    color: '#a78bfa',
    defaultConfig: {
      requesterVpcId: '',
      accepterVpcId: '',
      status: 'active',
    },
    calculateMonthlyCost: () => estimate([
      { label: 'VPC peering connection (no hourly charge)', amount: 0 },
      { label: 'Cross-AZ/region data transfer billed separately (not modeled)', amount: 0 },
    ]),
    getSpecSummary: (cfg) => `${cfg.requesterVpcId || '?'} ↔ ${cfg.accepterVpcId || '?'} (${cfg.status || 'active'})`,
  },

  'iam-root': {
    type: 'iam-root',
    name: 'AWS Account Root User',
    shortName: 'Root',
    category: 'Security & Identity',
    color: '#b91c1c',
    defaultConfig: { mfaEnabled: false, usedForDailyAdmin: true, hasAccessKeys: false },
    calculateMonthlyCost: () => estimate([{ label: 'Root user (no AWS charge)', amount: 0 }]),
    getSpecSummary: (cfg) => `${cfg.mfaEnabled ? 'MFA on' : 'MFA OFF'} • ${cfg.usedForDailyAdmin ? 'used for daily admin' : 'break-glass only'}`,
  },

  'iam-group': {
    type: 'iam-group',
    name: 'IAM Group',
    shortName: 'Group',
    category: 'Security & Identity',
    color: '#ea580c',
    defaultConfig: { policy: 'None' },
    calculateMonthlyCost: () => estimate([{ label: 'IAM group (no AWS charge)', amount: 0 }]),
    getSpecSummary: (cfg) => `Policy: ${cfg.policy || 'None'}`,
  },

  'target-group': {
    type: 'target-group',
    name: 'ELB Target Group',
    shortName: 'Target Group',
    category: 'Networking',
    color: '#f43f5e',
    defaultConfig: { protocol: 'HTTP', port: 80, healthCheckEnabled: false, healthCheckPath: '/' },
    calculateMonthlyCost: () => estimate([{ label: 'Target group (no charge; billed through the load balancer)', amount: 0 }]),
    getSpecSummary: (cfg) => `${cfg.protocol}:${cfg.port} • health check ${cfg.healthCheckEnabled ? cfg.healthCheckPath : 'off'}`,
  },

  'acm-certificate': {
    type: 'acm-certificate',
    name: 'AWS Certificate Manager',
    shortName: 'ACM Cert',
    category: 'Security & Identity',
    color: '#16a34a',
    defaultConfig: { domainName: 'shop.example.com', status: 'Pending validation' },
    calculateMonthlyCost: () => estimate([{ label: 'Public ACM certificates are free', amount: 0 }]),
    getSpecSummary: (cfg) => `${cfg.domainName} • ${cfg.status}`,
  },

  'shield': {
    type: 'shield',
    name: 'AWS Shield',
    shortName: 'Shield',
    category: 'Security & Identity',
    color: '#0284c7',
    defaultConfig: { tier: 'Standard' },
    calculateMonthlyCost: (cfg) => estimate([{ label: cfg.tier === 'Advanced' ? 'Shield Advanced ($3,000/month subscription)' : 'Shield Standard (automatic, no charge)', amount: cfg.tier === 'Advanced' ? 3000 : 0 }]),
    getSpecSummary: (cfg) => `Shield ${cfg.tier} • DDoS protection`,
  },

  'guardduty': {
    type: 'guardduty',
    name: 'Amazon GuardDuty',
    shortName: 'GuardDuty',
    category: 'Security & Identity',
    color: '#be123c',
    defaultConfig: { enabled: false },
    calculateMonthlyCost: (cfg) => estimate([{ label: 'GuardDuty (usage-based estimate)', amount: cfg.enabled ? 4 : 0 }]),
    getSpecSummary: (cfg) => cfg.enabled ? 'Enabled • CloudTrail/VPC Flow/DNS log analysis' : 'Disabled',
  },

  'inspector': {
    type: 'inspector',
    name: 'Amazon Inspector',
    shortName: 'Inspector',
    category: 'Security & Identity',
    color: '#7e22ce',
    defaultConfig: { enabled: false },
    calculateMonthlyCost: (cfg) => estimate([{ label: 'Inspector (usage-based estimate)', amount: cfg.enabled ? 3 : 0 }]),
    getSpecSummary: (cfg) => cfg.enabled ? 'Enabled • EC2 vulnerability scanning' : 'Disabled',
  },

  'macie': {
    type: 'macie',
    name: 'Amazon Macie',
    shortName: 'Macie',
    category: 'Security & Identity',
    color: '#0f766e',
    defaultConfig: { enabled: false },
    calculateMonthlyCost: (cfg) => estimate([{ label: 'Macie (usage-based estimate)', amount: cfg.enabled ? 5 : 0 }]),
    getSpecSummary: (cfg) => cfg.enabled ? 'Enabled • S3 PII discovery' : 'Disabled',
  },

  'detective': {
    type: 'detective',
    name: 'Amazon Detective',
    shortName: 'Detective',
    category: 'Security & Identity',
    color: '#4338ca',
    defaultConfig: { enabled: false },
    calculateMonthlyCost: (cfg) => estimate([{ label: 'Detective (usage-based estimate)', amount: cfg.enabled ? 4 : 0 }]),
    getSpecSummary: (cfg) => cfg.enabled ? 'Enabled • root-cause investigation' : 'Disabled',
  },

  'rekognition': {
    type: 'rekognition',
    name: 'Amazon Rekognition',
    shortName: 'Rekognition',
    category: 'AI & Machine Learning',
    color: '#0891b2',
    defaultConfig: { feature: 'Label detection', imagesThousands: 10 },
    calculateMonthlyCost: (cfg) => estimate([{ label: `Rekognition images (${cfg.imagesThousands ?? 0}K × $1.00/1K)`, amount: Number(cfg.imagesThousands || 0) }]),
    getSpecSummary: (cfg) => String(cfg.feature),
  },

  'textract': {
    type: 'textract',
    name: 'Amazon Textract',
    shortName: 'Textract',
    category: 'AI & Machine Learning',
    color: '#0d9488',
    defaultConfig: { feature: 'Detect text only', pagesThousands: 5 },
    calculateMonthlyCost: (cfg) => estimate([{ label: `Textract pages (${cfg.pagesThousands ?? 0}K × $1.50/1K)`, amount: Number(cfg.pagesThousands || 0) * 1.5 }]),
    getSpecSummary: (cfg) => String(cfg.feature),
  },

  'comprehend': {
    type: 'comprehend',
    name: 'Amazon Comprehend',
    shortName: 'Comprehend',
    category: 'AI & Machine Learning',
    color: '#7c3aed',
    defaultConfig: { feature: 'Entity recognition', unitsMillions: 1 },
    calculateMonthlyCost: (cfg) => estimate([{ label: 'Comprehend text units (estimate)', amount: Number(cfg.unitsMillions || 0) * 100 }]),
    getSpecSummary: (cfg) => `${cfg.feature} • plain-text NLP`,
  },

  'transcribe': {
    type: 'transcribe',
    name: 'Amazon Transcribe',
    shortName: 'Transcribe',
    category: 'AI & Machine Learning',
    color: '#db2777',
    defaultConfig: { piiRedaction: false, audioMinutesThousands: 10 },
    calculateMonthlyCost: (cfg) => estimate([{ label: `Transcribe audio (${cfg.audioMinutesThousands ?? 0}K min × $24/1K)`, amount: Number(cfg.audioMinutesThousands || 0) * 24 }]),
    getSpecSummary: (cfg) => `Speech to text • PII redaction ${cfg.piiRedaction ? 'on' : 'off'}`,
  },

  'polly': {
    type: 'polly',
    name: 'Amazon Polly',
    shortName: 'Polly',
    category: 'AI & Machine Learning',
    color: '#f59e0b',
    defaultConfig: { engine: 'Neural' },
    calculateMonthlyCost: () => estimate([{ label: 'Polly (estimate omitted)', amount: 0 }]),
    getSpecSummary: (cfg) => `Text to speech • ${cfg.engine}`,
  },

  'lex': {
    type: 'lex',
    name: 'Amazon Lex',
    shortName: 'Lex',
    category: 'AI & Machine Learning',
    color: '#2563eb',
    defaultConfig: { channel: 'Chat' },
    calculateMonthlyCost: () => estimate([{ label: 'Lex (estimate omitted)', amount: 0 }]),
    getSpecSummary: (cfg) => `Conversational bot • ${cfg.channel}`,
  },

  'kendra': {
    type: 'kendra',
    name: 'Amazon Kendra',
    shortName: 'Kendra',
    category: 'AI & Machine Learning',
    color: '#65a30d',
    defaultConfig: { edition: 'Developer' },
    calculateMonthlyCost: () => estimate([{ label: 'Kendra Developer edition (approx.)', amount: 810 }]),
    getSpecSummary: (cfg) => `Enterprise search • ${cfg.edition}`,
  },

  'sagemaker': {
    type: 'sagemaker',
    name: 'Amazon SageMaker',
    shortName: 'SageMaker',
    category: 'AI & Machine Learning',
    color: '#ea580c',
    defaultConfig: { mode: 'Custom model training', trainingHours: 100 },
    calculateMonthlyCost: (cfg) => estimate([{ label: `Training (${cfg.trainingHours ?? 0} hrs × $4.50/hr, estimate)`, amount: Number(cfg.trainingHours || 0) * 4.5 }]),
    getSpecSummary: (cfg) => `${cfg.mode} • build/train/host your own models`,
  },
};
