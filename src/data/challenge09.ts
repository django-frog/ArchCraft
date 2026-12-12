import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_09_ID = 'daily-01-multi-az-fault-isolation-eu-residency';
export const CHALLENGE_09_REGION = 'eu-central-1';
export const CHALLENGE_09_START_REGION = 'us-east-1';

export const CHALLENGE_09_METADATA = {
  id: CHALLENGE_09_ID,
  title: 'Day 1: Multi-AZ Fault Isolation & EU Data Residency',
  domain: 'Design Resilient Architectures & Design Secure Architectures (Shared Responsibility)',
  difficulty: 'Beginner',
  estimatedTime: '10–15 mins',
  sourcePattern:
    'Daily warm-up built on three SAA-C03 fundamentals: Regions are chosen for compliance and data residency, Availability Zones are separate failure domains inside a Region, and the Shared Responsibility Model splits duties between AWS (security OF the cloud) and the customer (security IN the cloud).',
} as const;

export const CHALLENGE_09_SYMPTOMS = [
  { title: 'Data Residency Risk', text: 'The workspace is set to us-east-1 (N. Virginia). A German fintech must keep customer data in Frankfurt (eu-central-1); storing or processing it in a US Region breaks the compliance requirement.' },
  { title: 'Single-AZ Blast Radius', text: 'Both subnets sit in the same Availability Zone and only one web server exists. A single data-centre failure (power, cooling, network) takes the whole application offline.' },
  { title: 'Unclear Responsibility Boundary', text: 'The team believes AWS patches the guest OS and that the customer secures the data centre. Under the Shared Responsibility Model for EC2 (IaaS) it is the other way round.' },
] as const;

export const CHALLENGE_09_GOALS = [
  'Region: switch the Region selector in the toolbar to Europe (Frankfurt) eu-central-1 so data stays in Germany.',
  'Fault isolation: put compute in at least two different Availability Zones of that Region (for example eu-central-1a and eu-central-1b). Set each subnet\'s Availability Zone, and add a second EC2 instance inside the second subnet.',
  'Shared Responsibility: on every EC2 instance set OS patching to Customer, security groups / guest firewall to Customer, hypervisor and host hardware to AWS, and physical data-centre security to AWS.',
] as const;

export const CHALLENGE_09_HINTS = [
  { tier: 'Tier 1 · Pick the Region', text: 'Compliance comes first: use the Region dropdown in the top toolbar and choose Europe (Frankfurt). When you switch, the subnet Availability Zones move to eu-central-1 automatically. Never leave a regulated workload in a Region that breaks the data-residency rule.' },
  { tier: 'Tier 2 · Use two Availability Zones', text: 'An Availability Zone is one or more discrete data centres with independent power and networking. Select app-subnet-b and set its Availability Zone to eu-central-1b, then add a second EC2 instance and drop it inside app-subnet-b (or duplicate web-server-1 and drag the copy in).' },
  { tier: 'Tier 3 · Draw the responsibility line', text: 'For EC2 you manage everything from the guest OS upwards: OS patches, applications, security groups, IAM. AWS manages the facilities, physical hardware, networking and the hypervisor. Select each instance and set the four "Shared responsibility" fields in the Inspector accordingly.' },
] as const;

export function createChallenge09Scenario(): ChallengeScenarioGraph {
  const subnet = (id: string, position: { x: number; y: number }, cidr: string): AppNode => ({
    id, type: 'containerNode', parentId: 'fintech-vpc', extent: 'parent', position,
    style: { width: 320, height: 260 },
    data: {
      label: id, serviceType: 'subnet', securityGroupIds: [],
      config: {
        tier: 'Private', purpose: 'Application', cidr, az: 'us-east-1a', multiAz: false, azs: [],
        mapPublicIpOnLaunch: false, routeTableName: `${id}-rt`,
        routeTable: [{ destination: '10.10.0.0/16', target: 'local' }],
      },
    },
  });
  const nodes: AppNode[] = [
    {
      id: 'fintech-vpc', type: 'containerNode', position: { x: 40, y: 40 }, style: { width: 760, height: 380 },
      data: { label: 'fintech-vpc', serviceType: 'vpc', securityGroupIds: [], config: { cidr: '10.10.0.0/16', natGateways: 0, dataProcessedGb: 0 } },
    },
    subnet('app-subnet-a', { x: 30, y: 90 }, '10.10.1.0/24'),
    subnet('app-subnet-b', { x: 400, y: 90 }, '10.10.2.0/24'),
    {
      id: 'web-server-1', type: 'serviceNode', parentId: 'app-subnet-a', extent: 'parent', position: { x: 60, y: 90 },
      data: {
        label: 'web-server-1', serviceType: 'ec2', securityGroupIds: [],
        config: {
          ...AWS_CATALOG.ec2.defaultConfig, count: 1,
          // The common misconceptions the learner has to correct.
          osPatchingOwner: 'AWS', physicalSecurityOwner: 'Customer',
        },
        notes: 'The only web server. Its responsibility settings contain two classic mistakes.',
      },
    },
  ];
  return { projectName: 'Frankfurt FinTech — Resilient & Compliant', region: CHALLENGE_09_START_REGION, nodes, edges: [] as AppEdge[], securityGroups: [] };
}
