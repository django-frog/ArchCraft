import type { AppEdge, AppNode } from '../store/useArchStore';
import type { SecurityGroup } from '../types/architecture';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_01_ID = 'saa-01-elastic-web-evolution';
export const CHALLENGE_01_VPC_ID = 'prod-vpc';
export const CHALLENGE_01_LEGACY_EC2_ID = 'legacy-monolith-ec2';

export const CHALLENGE_01_METADATA = {
  id: CHALLENGE_01_ID,
  title: 'Web Tier Evolution: Eliminate Single Points of Failure',
  domain: 'Design Resilient Architectures (Domain 1) & Design Secure Architectures (Domain 2)',
  difficulty: 'Intermediate',
  estimatedTime: '15–20 mins',
  sourcePattern:
    'Inspired by the single-server-to-elastic WordPress/web architecture evolution lab: refactor a stateful monolithic EC2 + local-DB deployment into a stateless, Multi-AZ, auto-scaling, decoupled architecture for "ShopStream", a fast-growing e-commerce/content app that suffers outages during traffic spikes and deployment freezes.',
} as const;

export const CHALLENGE_01_SYMPTOMS = [
  {
    title: 'Single Availability Zone Failure Domain',
    text: 'If us-east-1a degrades, 100% of compute and data go offline.',
  },
  {
    title: 'Stateful Compute Bottleneck',
    text: 'User uploads live on local EBS storage; adding a second EC2 instance causes missing images/broken sessions across instances.',
  },
  {
    title: 'Coupled Compute & Database Contention',
    text: 'CPU spikes from PHP/Node web workers starve the local MySQL process of memory and IOPS.',
  },
  {
    title: 'Direct Public Exposure',
    text: 'The EC2 instance has a public IP, unrestricted SSH (port 22), and open MySQL (port 3306) exposed to the entire internet.',
  },
  {
    title: 'Zero Horizontal Elasticity',
    text: 'No load balancer or Auto Scaling Group exists to absorb flash-sale traffic bursts.',
  },
] as const;

export const CHALLENGE_01_GOALS = [
  'Multi-AZ network segmentation: 2 public subnets (ALB / NAT), 2 private application subnets and 2 private data subnets across us-east-1a and us-east-1b, all inside prod-vpc. A single Multi-AZ subnet from the palette also counts as covering both AZs.',
  'Elastic, stateless compute: an internet-facing ALB spanning both public subnets forwards to an Auto Scaling Group (min ≥ 2, desired ≥ 2, max ≥ 4) in the private application subnets. The standalone public EC2 is gone.',
  'Decoupled state: user media moves to Amazon S3 (or Multi-AZ EFS) connected to the app tier, and MySQL moves to Amazon RDS with Multi-AZ = true, Publicly Accessible = false, in the private data subnets.',
  'Security group chaining: 0.0.0.0/0 → alb-sg (80/443) → app-sg (from alb-sg only) → db-sg (3306 from app-sg only). No 0.0.0.0/0 on backend tiers and port 22 is not open to the internet anywhere.',
] as const;

export const CHALLENGE_01_HINTS = [
  {
    tier: 'Tier 1 · Network & AZ layout',
    text: 'Think in three tiers × two AZs = six subnets. Keep the existing public-subnet-1a and add a second public subnet in us-east-1b. Add two Private subnets for the application tier and two more Private subnets for the data tier, one per AZ each, all dropped inside prod-vpc. Use non-overlapping /24s such as 10.0.1.0/24 … 10.0.6.0/24. Shortcut: one Multi-AZ Subnet (palette) per tier counts for both AZs. A subnet is "public" because of its route table (0.0.0.0/0 → igw), not because of its name.',
  },
  {
    tier: 'Tier 2 · Stateless storage & DB decoupling',
    text: 'Delete legacy-monolith-ec2 and its local MySQL/EBS state. Add an Auto Scaling Group in a private app subnet and tick the second private app subnet under "Also spans subnets"; set min 2 / desired 2 / max 4. Add an Application Load Balancer in a public subnet and tick the other public subnet too, then draw ALB → ASG. Add an S3 bucket for /var/www/uploads and connect it to the ASG. Add an RDS MySQL instance in a data subnet, tick the second data subnet, choose "Multi-AZ DB Instance (2x)" and leave Publicly Accessible off.',
  },
  {
    tier: 'Tier 3 · Security Group chaining & route table fix',
    text: 'Delete monolith-sg (it opens 22 and 3306 to 0.0.0.0/0). Create three groups in the Security Group manager: alb-sg (TCP 80 and 443 from CIDR 0.0.0.0/0), app-sg (TCP 80/443 whose source is the SG alb-sg, not a CIDR) and db-sg (TCP 3306 whose source is the SG app-sg). Attach alb-sg to the ALB, app-sg to the ASG, db-sg to RDS. Route tables: public subnets keep 0.0.0.0/0 → igw; private app subnets use 0.0.0.0/0 → nat-gw (add a NAT Gateway in each public subnet) or no default route; private data subnets should have only the local route, so delete their 0.0.0.0/0 entry.',
  },
] as const;

const MONOLITH_SG_ID = 'monolith-sg';

export function createChallenge01SecurityGroups(): SecurityGroup[] {
  return [
    {
      id: MONOLITH_SG_ID,
      name: 'monolith-sg',
      vpcId: CHALLENGE_01_VPC_ID,
      description: 'Legacy all-in-one web + MySQL host (far too open)',
      rules: [
        { id: 'mono-http', direction: 'inbound', protocol: 'TCP', portRange: '80', sourceOrDest: '0.0.0.0/0', description: 'HTTP from anywhere' },
        { id: 'mono-https', direction: 'inbound', protocol: 'TCP', portRange: '443', sourceOrDest: '0.0.0.0/0', description: 'HTTPS from anywhere' },
        { id: 'mono-ssh', direction: 'inbound', protocol: 'TCP', portRange: '22', sourceOrDest: '0.0.0.0/0', description: 'SSH from anywhere (critical flaw)' },
        { id: 'mono-mysql', direction: 'inbound', protocol: 'TCP', portRange: '3306', sourceOrDest: '0.0.0.0/0', description: 'MySQL from anywhere (critical flaw)' },
        { id: 'mono-out', direction: 'outbound', protocol: 'ALL', portRange: 'ALL', sourceOrDest: '0.0.0.0/0', description: 'All outbound' },
      ],
    },
  ];
}

export interface ChallengeScenarioGraph {
  projectName: string;
  region?: string;
  nodes: AppNode[];
  edges: AppEdge[];
  securityGroups: SecurityGroup[];
}

/**
 * The exact broken starting topology. Every call returns fresh objects so a
 * reset can never be affected by edits made to a previous attempt.
 */
export function createChallenge01Scenario(): ChallengeScenarioGraph {
  const nodes: AppNode[] = [
    {
      id: CHALLENGE_01_VPC_ID,
      type: 'containerNode',
      position: { x: 40, y: 40 },
      style: { width: 1280, height: 720 },
      data: {
        label: 'prod-vpc',
        serviceType: 'vpc',
        // NAT gateways are modelled as their own nodes in this challenge.
        config: { cidr: '10.0.0.0/16', natGateways: 0, dataProcessedGb: 0 },
        securityGroupIds: [],
      },
    },
    {
      id: 'public-subnet-1a',
      type: 'containerNode',
      parentId: CHALLENGE_01_VPC_ID,
      extent: 'parent',
      position: { x: 40, y: 100 },
      style: { width: 380, height: 560 },
      data: {
        label: 'public-subnet-1a',
        serviceType: 'subnet',
        config: {
          tier: 'Public',
          purpose: 'General',
          cidr: '10.0.1.0/24',
          az: 'us-east-1a',
          mapPublicIpOnLaunch: true,
          routeTableName: 'public-rt',
          routeTable: [
            { destination: '10.0.0.0/16', target: 'local' },
            { destination: '0.0.0.0/0', target: 'igw' },
          ],
        },
        securityGroupIds: [],
      },
    },
    {
      id: 'prod-igw',
      type: 'serviceNode',
      parentId: CHALLENGE_01_VPC_ID,
      extent: 'parent',
      position: { x: 480, y: 120 },
      data: {
        label: 'prod-igw',
        serviceType: 'igw',
        config: { ...AWS_CATALOG.igw.defaultConfig, attachedVpcId: CHALLENGE_01_VPC_ID },
        securityGroupIds: [],
      },
    },
    {
      id: CHALLENGE_01_LEGACY_EC2_ID,
      type: 'serviceNode',
      parentId: 'public-subnet-1a',
      extent: 'parent',
      position: { x: 70, y: 160 },
      data: {
        label: 'legacy-monolith-ec2',
        serviceType: 'ec2',
        config: {
          ...AWS_CATALOG.ec2.defaultConfig,
          instanceType: 't3.large',
          count: 1,
          os: 'Linux',
          rootVolumeGb: 200,
          publicIp: true,
          localDatabase: 'MySQL',
          localMediaPath: '/var/www/uploads',
        },
        securityGroupIds: [MONOLITH_SG_ID],
        notes:
          'Runs the web app AND a local MySQL database, and stores user-uploaded media on the local EBS root volume (/var/www/uploads).',
      },
    },
  ];

  return {
    projectName: 'ShopStream — Web Tier Evolution',
    region: 'us-east-1',
    nodes,
    edges: [],
    securityGroups: createChallenge01SecurityGroups(),
  };
}
