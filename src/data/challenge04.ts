import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_04_ID = 'saa-04-nat-vpc-endpoint-cost-optimization';
export const CHALLENGE_04_VPC_ID = 'finops-vpc';

export const CHALLENGE_04_METADATA = {
  id: CHALLENGE_04_ID,
  title: 'The $4,000 NAT Bill: Cut Cross-AZ & Gateway Spend',
  domain: 'Design Cost-Optimized Architectures (Domain 4) & Design Resilient Architectures (Domain 1)',
  difficulty: 'Intermediate',
  estimatedTime: '15–20 mins',
  sourcePattern:
    'Inspired by AWS VPC networking and FinOps labs: DataPulse, a data-processing and media pipeline, pushes tens of terabytes a month to Amazon S3 and Amazon DynamoDB from private workers in two AZs, all through a single NAT Gateway in us-east-1a. Eliminate the avoidable NAT data-processing and cross-AZ charges without breaking legitimate internet egress.',
} as const;

export const CHALLENGE_04_SYMPTOMS = [
  {
    title: 'Avoidable NAT Data-Processing Fees',
    text: 'High-volume S3 and DynamoDB traffic is routed through the NAT Gateway instead of a free Gateway VPC Endpoint, incurring per-GB NAT data processing charges.',
  },
  {
    title: 'Cross-AZ Data Transfer Overhead',
    text: 'Workloads in priv-compute-1b (us-east-1b) routing through single-nat-1a (us-east-1a) incur cross-AZ data transfer charges in addition to NAT processing fees.',
  },
  {
    title: 'Single-AZ NAT Availability Risk',
    text: 'Because single-nat-1a lives only in us-east-1a, a failure in us-east-1a cuts off NAT-routed outbound connectivity for workloads across both AZs.',
  },
  {
    title: 'Route Table Prefix-List Bypass',
    text: 'Without Gateway VPC Endpoints associated with priv-rt-1a and priv-rt-1b, S3 and DynamoDB traffic falls back to the default 0.0.0.0/0 NAT route.',
  },
  {
    title: 'Unexamined Cost vs. HA Trade-Off',
    text: 'Adding a second NAT Gateway in us-east-1b improves AZ redundancy and removes cross-AZ NAT routing for us-east-1b, but adds another hourly NAT Gateway + public IPv4 cost, so S3/DynamoDB should be offloaded to Gateway VPC Endpoints first.',
  },
] as const;

export const CHALLENGE_04_GOALS = [
  'S3 Gateway VPC Endpoint: add a VPC Endpoint of type Gateway for S3 inside finops-vpc and associate it with BOTH private route tables (priv-rt-1a and priv-rt-1b).',
  'DynamoDB Gateway VPC Endpoint: add a second Gateway endpoint for DynamoDB, also associated with both private route tables. Interface endpoints are the wrong tool here: they cost per hour per AZ and per GB.',
  'Clean traffic flow: S3 and DynamoDB traffic from the private workers takes the endpoint route, while internet-bound egress still reaches a NAT Gateway.',
  'AZ-aware NAT: either each private subnet routes 0.0.0.0/0 to a NAT Gateway in its own AZ (add a NAT in pub-subnet-1b and repoint priv-rt-1b), or keep the single NAT and explicitly acknowledge the cost/HA trade-off on the NAT Gateway.',
] as const;

export const CHALLENGE_04_HINTS = [
  {
    tier: 'Tier 1 · Gateway endpoints, not Interface',
    text: 'S3 and DynamoDB are the two services with free Gateway VPC Endpoints. Drag two VPC Endpoint nodes into finops-vpc, set Endpoint Type to "Gateway (S3/DynamoDB)", and set Target Service to s3 on one and dynamodb on the other. Interface (PrivateLink) endpoints bill per AZ-hour plus per GB, so they would not remove the cost.',
  },
  {
    tier: 'Tier 2 · Associate the route tables',
    text: 'A Gateway endpoint only works for subnets whose route table it is associated with: it adds a prefix-list route to those tables. Open each endpoint and tick BOTH private route tables, priv-rt-1a and priv-rt-1b. Leave the public-rt table alone. Watch the NAT Gateway cost on the canvas fall as traffic moves onto the endpoints.',
  },
  {
    tier: 'Tier 3 · NAT and AZ alignment',
    text: 'What remains on the NAT is internet egress, and priv-compute-1b still crosses an AZ boundary to reach single-nat-1a. Option A (resilient): add a NAT Gateway inside pub-subnet-1b and change the 0.0.0.0/0 route of priv-compute-1b to that NAT. Option B (cheapest): keep one NAT and tick "Acknowledge single-AZ NAT cost/HA trade-off" on it. Either is a valid exam answer if you can justify it.',
  },
] as const;

const WORKER_PROFILE = { s3TransferGb: 32500, ddbTransferGb: 7500, internetGb: 2500 } as const;

const worker = (id: string, label: string, parentId: string): AppNode => ({
  id,
  type: 'serviceNode',
  parentId,
  extent: 'parent',
  position: { x: 70, y: 90 },
  data: {
    label,
    serviceType: 'ec2',
    config: {
      ...AWS_CATALOG.ec2.defaultConfig,
      instanceType: 'm6i.large',
      count: 4,
      os: 'Linux',
      ...WORKER_PROFILE,
    },
    securityGroupIds: [],
    notes: 'Pushes heavy S3 backups/artifacts and DynamoDB reads/writes (about 40 TB/mo each) plus a little internet egress.',
  },
});

const subnet = (
  id: string,
  parentId: string,
  position: { x: number; y: number },
  cidr: string,
  az: string,
  tier: 'Public' | 'Private',
  routeTableId: string,
  defaultTarget: string
): AppNode => ({
  id,
  type: 'containerNode',
  parentId,
  extent: 'parent',
  position,
  style: { width: 320, height: tier === 'Public' ? 240 : 280 },
  data: {
    label: id,
    serviceType: 'subnet',
    config: {
      tier,
      purpose: tier === 'Public' ? 'General' : 'Application',
      cidr,
      az,
      mapPublicIpOnLaunch: tier === 'Public',
      routeTableId,
      routeTableName: routeTableId,
      routeTable: [
        { destination: '10.50.0.0/16', target: 'local' },
        { destination: '0.0.0.0/0', target: defaultTarget },
      ],
    },
    securityGroupIds: [],
  },
});

export function createChallenge04Scenario(): ChallengeScenarioGraph {
  const nodes: AppNode[] = [
    {
      id: CHALLENGE_04_VPC_ID,
      type: 'containerNode',
      position: { x: 40, y: 40 },
      style: { width: 780, height: 700 },
      data: {
        label: 'finops-vpc',
        serviceType: 'vpc',
        // NAT Gateways are modelled as their own nodes in this challenge.
        config: { cidr: '10.50.0.0/16', natGateways: 0, dataProcessedGb: 0 },
        securityGroupIds: [],
      },
    },
    {
      id: 'finops-igw',
      type: 'serviceNode',
      parentId: CHALLENGE_04_VPC_ID,
      extent: 'parent',
      position: { x: 340, y: 40 },
      data: { label: 'finops-igw', serviceType: 'igw', config: { ...AWS_CATALOG.igw.defaultConfig, attachedVpcId: CHALLENGE_04_VPC_ID }, securityGroupIds: [] },
    },
    subnet('pub-subnet-1a', CHALLENGE_04_VPC_ID, { x: 30, y: 130 }, '10.50.1.0/24', 'us-east-1a', 'Public', 'public-rt', 'finops-igw'),
    subnet('pub-subnet-1b', CHALLENGE_04_VPC_ID, { x: 430, y: 130 }, '10.50.2.0/24', 'us-east-1b', 'Public', 'public-rt', 'finops-igw'),
    subnet('priv-compute-1a', CHALLENGE_04_VPC_ID, { x: 30, y: 400 }, '10.50.11.0/24', 'us-east-1a', 'Private', 'priv-rt-1a', 'single-nat-1a'),
    subnet('priv-compute-1b', CHALLENGE_04_VPC_ID, { x: 430, y: 400 }, '10.50.12.0/24', 'us-east-1b', 'Private', 'priv-rt-1b', 'single-nat-1a'),
    {
      id: 'single-nat-1a',
      type: 'serviceNode',
      parentId: 'pub-subnet-1a',
      extent: 'parent',
      position: { x: 70, y: 90 },
      data: {
        label: 'single-nat-1a',
        serviceType: 'nat-gateway',
        config: {
          ...AWS_CATALOG['nat-gateway'].defaultConfig,
          dataProcessedGb: 85000,
          deriveTrafficFromWorkloads: true,
          acknowledgeSingleAzNatTradeoff: false,
        },
        securityGroupIds: [],
        notes: 'The only NAT Gateway: us-east-1a. Processes about 85,000 GB/mo: 65,000 S3 + 15,000 DynamoDB + 5,000 internet.',
      },
    },
    worker('worker-node-1a', 'worker-node-1a', 'priv-compute-1a'),
    worker('worker-node-1b', 'worker-node-1b', 'priv-compute-1b'),
    {
      id: 'analytics-s3-bucket',
      type: 'serviceNode',
      position: { x: 900, y: 300 },
      data: {
        label: 'analytics-s3-bucket',
        serviceType: 's3',
        config: { ...AWS_CATALOG.s3.defaultConfig, storageGb: 5000, monthlyTransferGb: 65000 },
        securityGroupIds: [],
        notes: 'Receives/serves about 65,000 GB/mo from the private workers.',
      },
    },
    {
      id: 'metadata-ddb-table',
      type: 'serviceNode',
      position: { x: 900, y: 520 },
      data: {
        label: 'metadata-ddb-table',
        serviceType: 'dynamodb',
        config: { ...AWS_CATALOG.dynamodb.defaultConfig, monthlyTransferGb: 15000 },
        securityGroupIds: [],
        notes: 'Receives/serves about 15,000 GB/mo from the private workers.',
      },
    },
  ];

  const flow = (id: string, source: string, target: string, label: string): AppEdge => ({
    id,
    source,
    target,
    type: 'smoothstep',
    animated: true,
    data: { protocol: 'HTTPS', port: '443', label },
  });

  return {
    projectName: 'DataPulse — The $4,000 NAT Bill',
    region: 'us-east-1',
    nodes,
    edges: [
      flow('e-1a-s3', 'worker-node-1a', 'analytics-s3-bucket', 'S3 (via NAT)'),
      flow('e-1a-ddb', 'worker-node-1a', 'metadata-ddb-table', 'DynamoDB (via NAT)'),
      flow('e-1b-s3', 'worker-node-1b', 'analytics-s3-bucket', 'S3 (via NAT)'),
      flow('e-1b-ddb', 'worker-node-1b', 'metadata-ddb-table', 'DynamoDB (via NAT)'),
    ],
    securityGroups: [],
  };
}
