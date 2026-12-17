import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_16_ID = 'daily-08-alb-path-routing-tls-auto-scaling';
export const VPC_ID_16 = 'shop-vpc';
export const SHOP_CIDR = '10.0.0.0/16';

export const CHALLENGE_16_METADATA = {
  id: CHALLENGE_16_ID,
  title: 'Day 8: Path-Based ALB Routing, TLS Termination & Auto Scaling',
  domain: 'Design Resilient & High-Performing Architectures',
  difficulty: 'Intermediate',
  estimatedTime: '15–20 mins',
  sourcePattern:
    'A web store runs on one EC2 instance that receives raw HTTP from the internet. Upgrade it to an elastic, highly available design: an Application Load Balancer terminating HTTPS with an ACM certificate, path-based routing of /api/* to an API target group and everything else to a web target group, and an Auto Scaling Group across two AZs scaling on CPU with an extra scheduled boost for Friday peaks.',
} as const;

export const CHALLENGE_16_SYMPTOMS = [
  { title: 'Plain HTTP, No TLS', text: 'Customers reach the store over unencrypted HTTP on port 80. Passwords and card details cross the internet in clear text.' },
  { title: 'One Instance, One AZ', text: 'A single EC2 instance in one AZ is a single point of failure and cannot absorb Friday traffic peaks.' },
  { title: 'No Routing, No Health Checks', text: 'API and web traffic hit the same box. Nothing checks whether it is healthy, and nothing adds capacity when CPU saturates.' },
] as const;

export const CHALLENGE_16_GOALS = [
  'Add an Application Load Balancer (not an NLB) in public subnets across at least two AZs with an HTTPS listener on 443 and an issued ACM certificate attached.',
  'Create two Target Groups, web-tg and api-tg, both with health checks enabled. Route the default rule (/*) to web-tg and the /api/* path rule to api-tg.',
  'Add an Auto Scaling Group spanning two AZs (ideally in private subnets behind the ALB) registered with web-tg, with min 2, desired 2 and max at least 6.',
  'Scale on demand with a Target Tracking policy at 60% average CPU, plus a Scheduled scaling action for Friday peak hours.',
  'Stop exposing the single instance directly: the internet should reach the store only through the load balancer.',
] as const;

export const CHALLENGE_16_HINTS = [
  { tier: 'Tier 1 · Pick the right load balancer', text: 'Only an Application Load Balancer works at Layer 7 and can route by URL path (/api/*). A Network Load Balancer works at Layer 4 (TCP/TLS/UDP) and has no path rules; a Gateway Load Balancer fronts virtual appliances. Set the ALB in the public subnets of both AZs (use "Also attached to subnets").' },
  { tier: 'Tier 2 · TLS and routing', text: 'Add an ACM certificate (status Issued) and select it on the ALB, then set the listener to HTTPS on port 443. Add two Target Groups labelled web-tg and api-tg, enable health checks on both, then on the ALB set the default rule to web-tg and the /api/* rule to api-tg.' },
  { tier: 'Tier 3 · Elastic fleet', text: 'Add an ASG inside a private subnet, extend it to the second AZ with "Also spans subnets", register it with web-tg, set min 2 / desired 2 / max 6, enable the target tracking policy at 60% CPU, and enable scheduled scaling with a Friday cron such as cron(0 16 ? * FRI *) and a higher minimum capacity. Use the ELB health check type so unhealthy targets are replaced.' },
] as const;

export function createChallenge16Scenario(): ChallengeScenarioGraph {
  const subnet = (id: string, tier: 'Public' | 'Private', cidr: string, az: string, x: number, y: number, extra: AppNode[] = []): AppNode[] => [
    {
      id, type: 'containerNode', parentId: VPC_ID_16, extent: 'parent', position: { x, y }, style: { width: 300, height: 190 },
      data: { label: id, serviceType: 'subnet', securityGroupIds: [], config: { tier, purpose: tier === 'Public' ? 'General' : 'Application', cidr, az, multiAz: false, azs: [], mapPublicIpOnLaunch: tier === 'Public',
        routeTable: [{ destination: SHOP_CIDR, target: 'local' }, ...(tier === 'Public' ? [{ destination: '0.0.0.0/0', target: 'igw-shop' }] : [{ destination: '0.0.0.0/0', target: 'nat-gw' }])] } },
    },
    ...extra,
  ];
  const nodes: AppNode[] = [
    { id: 'shoppers', type: 'serviceNode', position: { x: -240, y: 200 }, data: { label: 'shoppers', serviceType: 'client', securityGroupIds: [], config: { platform: 'Browsers (HTTP/HTTPS)' } } },
    { id: VPC_ID_16, type: 'containerNode', position: { x: 40, y: 40 }, style: { width: 700, height: 520 }, data: { label: VPC_ID_16, serviceType: 'vpc', securityGroupIds: [], config: { cidr: SHOP_CIDR, natGateways: 1, dataProcessedGb: 100 } } },
    { id: 'igw-shop', type: 'serviceNode', parentId: VPC_ID_16, extent: 'parent', position: { x: 300, y: 20 }, data: { label: 'igw-shop', serviceType: 'igw', securityGroupIds: [], config: { ...AWS_CATALOG.igw.defaultConfig, attachedVpcId: VPC_ID_16 } } },
    ...subnet('public-a', 'Public', '10.0.1.0/24', 'us-east-1a', 30, 80, [
      { id: 'web-store', type: 'serviceNode', parentId: 'public-a', extent: 'parent', position: { x: 50, y: 70 }, data: { label: 'web-store', serviceType: 'ec2', securityGroupIds: [], config: { ...AWS_CATALOG.ec2.defaultConfig, instanceType: 't3.medium', count: 1, publicIp: true }, notes: 'Single instance serving web and API over HTTP.' } },
    ]),
    ...subnet('public-b', 'Public', '10.0.2.0/24', 'us-east-1b', 370, 80),
    ...subnet('private-a', 'Private', '10.0.11.0/24', 'us-east-1a', 30, 300),
    ...subnet('private-b', 'Private', '10.0.12.0/24', 'us-east-1b', 370, 300),
  ];
  const edges: AppEdge[] = [{ id: 'e-http', source: 'shoppers', target: 'web-store', data: { protocol: 'HTTP', port: '80', label: 'HTTP :80 (clear text)' } }];
  return { projectName: 'Elastic Web Store — ALB, TLS & Auto Scaling', region: 'us-east-1', nodes, edges, securityGroups: [] };
}
