import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_15_ID = 'daily-07-two-tier-public-private-vpc-nat';
export const VPC_ID_15 = 'main-vpc';
export const VPC_CIDR_15 = '10.0.0.0/16';
export const IGW_ID_15 = 'igw-main';
export const WEB_NODES_15 = ['web-1', 'web-2'] as const;
export const APP_NODES_15 = ['app-1', 'app-2'] as const;

export const CHALLENGE_15_METADATA = {
  id: CHALLENGE_15_ID,
  title: 'Day 7: Designing a 2-Tier Public/Private VPC with NAT Gateways',
  domain: 'Design Secure Architectures (VPC networking)',
  difficulty: 'Intermediate',
  estimatedTime: '15–20 mins',
  sourcePattern:
    'A VPC (10.0.0.0/16) has an Internet Gateway and a single public subnet (10.0.1.0/24) holding both the Web Tier and the Backend App servers, all reachable from the internet. Isolate the backend from inbound internet traffic while still letting it download OS and security patches, using public and private subnets in two AZs and NAT Gateways.',
} as const;

export const CHALLENGE_15_SYMPTOMS = [
  { title: 'Backend Servers Are Internet-Reachable', text: 'app-1 and app-2 sit in the same public subnet as the web servers, with public IPs and a route to the Internet Gateway. Anyone on the internet can try to connect to them.' },
  { title: 'Single AZ, Single Subnet', text: 'Everything lives in one subnet in one Availability Zone, so one AZ outage takes down both tiers.' },
  { title: 'One Route Table for Everything', text: 'The only route table sends 0.0.0.0/0 to igw-main. There is no private route table and no NAT Gateway, so a private subnet could not reach the internet for patches.' },
] as const;

export const CHALLENGE_15_GOALS = [
  'Create at least two Public subnets and two Private subnets across two AZs, with valid, non-overlapping CIDRs inside 10.0.0.0/16 (AWS reserves 5 IPs in every subnet).',
  'Place web-1 and web-2 in Public subnets whose route table sends 0.0.0.0/0 to the Internet Gateway (igw-main).',
  'Place app-1 and app-2 in Private subnets (Map Public IP on Launch off) whose route table sends 0.0.0.0/0 to a NAT Gateway.',
  'Place the NAT Gateway itself inside a Public subnet so its own traffic can reach the Internet Gateway.',
] as const;

export const CHALLENGE_15_HINTS = [
  { tier: 'Tier 1 · What makes a subnet public?', text: 'A subnet is public only because its route table has 0.0.0.0/0 → Internet Gateway. A private subnet has no route to the IGW. The "tier" label alone changes nothing: the route decides.' },
  { tier: 'Tier 2 · Lay out four subnets', text: 'For example public 10.0.1.0/24 (us-east-1a) and 10.0.2.0/24 (us-east-1b), private 10.0.11.0/24 (us-east-1a) and 10.0.12.0/24 (us-east-1b). Drag web-1/web-2 into the public subnets and app-1/app-2 into the private ones. Set Map Public IP on Launch off for private subnets and untick Assign Public IP on the app instances.' },
  { tier: 'Tier 3 · NAT placement', text: 'Add a NAT Gateway inside a PUBLIC subnet. Then give each private subnet a route 0.0.0.0/0 → that NAT Gateway (use its node id as the target). A NAT Gateway in a private subnet has no path to the IGW, so patch downloads silently black-hole. For production resilience use one NAT per AZ.' },
] as const;

export function createChallenge15Scenario(): ChallengeScenarioGraph {
  const ec2 = (id: string, x: number, y: number): AppNode => ({
    id, type: 'serviceNode', parentId: 'shared-public-subnet', extent: 'parent', position: { x, y },
    data: { label: id, serviceType: 'ec2', securityGroupIds: [], config: { ...AWS_CATALOG.ec2.defaultConfig, instanceType: 't3.small', count: 1, publicIp: true }, notes: id.startsWith('web') ? 'Web tier.' : 'Backend app tier. Needs outbound patching only.' },
  });
  const nodes: AppNode[] = [
    { id: VPC_ID_15, type: 'containerNode', position: { x: 40, y: 40 }, style: { width: 900, height: 560 }, data: { label: 'main-vpc', serviceType: 'vpc', securityGroupIds: [], config: { cidr: VPC_CIDR_15, natGateways: 0, dataProcessedGb: 100 } } },
    { id: IGW_ID_15, type: 'serviceNode', parentId: VPC_ID_15, extent: 'parent', position: { x: 700, y: 40 }, data: { label: IGW_ID_15, serviceType: 'igw', securityGroupIds: [], config: { ...AWS_CATALOG.igw.defaultConfig, attachedVpcId: VPC_ID_15 } } },
    {
      id: 'shared-public-subnet', type: 'containerNode', parentId: VPC_ID_15, extent: 'parent', position: { x: 30, y: 90 }, style: { width: 620, height: 260 },
      data: { label: 'shared-public-subnet', serviceType: 'subnet', securityGroupIds: [], config: { tier: 'Public', purpose: 'General', cidr: '10.0.1.0/24', az: 'us-east-1a', multiAz: false, azs: [], mapPublicIpOnLaunch: true, routeTableName: 'main-route-table', routeTable: [{ destination: VPC_CIDR_15, target: 'local' }, { destination: '0.0.0.0/0', target: IGW_ID_15 }] } },
    },
    ec2('web-1', 30, 70), ec2('web-2', 170, 70), ec2('app-1', 320, 70), ec2('app-2', 460, 70),
  ];
  return { projectName: '2-Tier VPC — Public/Private with NAT', region: 'us-east-1', nodes, edges: [] as AppEdge[], securityGroups: [] };
}
