import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_08_ID = 'saa-08-hybrid-vpn-ssm-cloudwatch-ops';
export const CHALLENGE_08_VPC_ID = 'ops-vpc';
export const CHALLENGE_08_CGW_ID = 'onprem-branch-gw';

export const CHALLENGE_08_METADATA = {
  id: CHALLENGE_08_ID,
  title: 'Blind & Exposed Hybrid Fleet: Site-to-Site VPN, SSM Ops & CloudWatch',
  domain: 'Design Resilient Architectures (Domain 1) & Design Secure Architectures (Domain 2)',
  difficulty: 'Intermediate-Advanced',
  estimatedTime: '20–25 mins',
  sourcePattern:
    'Inspired by AWS hybrid connectivity and operational management labs: connect an on-premises edge router through a Site-to-Site VPN, eliminate inbound SSH port 22 and unmanaged bastion hosts with AWS Systems Manager Session Manager, and add CloudWatch metrics, logs and alarms for operational visibility.',
} as const;

export const CHALLENGE_08_SYMPTOMS = [
  { title: 'Unencrypted or Missing Hybrid Tunnel', text: 'Traffic between 172.16.0.0/16 (on-premises) and 10.80.0.0/16 (AWS VPC) lacks an active Site-to-Site VPN connection across encrypted IPsec tunnels.' },
  { title: 'Public SSH Exposure & Bastion Overhead', text: 'legacy-bastion-ec2 exposes TCP port 22 to 0.0.0.0/0 on a public IP, expanding the attack surface and requiring key and bastion management.' },
  { title: 'No Zero-Trust Remote Shell / Fleet Ops', text: 'telemetry-node-1a and telemetry-node-1b are not managed through AWS Systems Manager (SSM) with IAM instance profiles, forcing engineers through risky bastion hops.' },
  { title: 'Operational Blindness (No CloudWatch Alarms/Logs)', text: 'High CPU, disk or memory pressure and application errors on the private instances have no CloudWatch logs or metrics and no actionable alarms.' },
  { title: 'Incomplete Hybrid Route Propagation', text: 'Without a VPN gateway attached to ops-vpc and a route (or propagation) for 172.16.0.0/16, private workloads cannot reliably reach on-premises services.' },
] as const;

export const CHALLENGE_08_GOALS = [
  'VPN: add a VPN Gateway (Virtual Private Gateway or Transit Gateway) inside ops-vpc, connect it to onprem-branch-gw, and tick "Site-to-Site VPN connection active" and "IPsec tunnels (encrypted)".',
  'Routing: both private subnets need a route for 172.16.0.0/16 pointing at the VPN gateway (or turn on route propagation on the gateway). The on-premises and VPC CIDRs must not overlap.',
  'SSM instead of SSH: no instance may have SSH port 22 open to 0.0.0.0/0 (delete legacy-bastion-ec2 or close it). Tick "Managed by Systems Manager" on both telemetry nodes and connect an Interface VPC endpoint for ssm in ops-vpc to both.',
  'Observability: add CloudWatch with alarms and log aggregation enabled, connect it to both telemetry nodes, and tick CloudWatch monitoring on both.',
] as const;

export const CHALLENGE_08_HINTS = [
  { tier: 'Tier 1 · Site-to-Site VPN', text: 'Drop a VPN Gateway inside ops-vpc (this attaches it). Connect it to onprem-branch-gw, then tick "Site-to-Site VPN connection active" and "IPsec tunnels (encrypted)". Add a 172.16.0.0/16 route to the gateway on ops-priv-1a and ops-priv-1b (the gateway appears in the route target list), or tick "Route propagation enabled".' },
  { tier: 'Tier 2 · Replace the bastion with SSM', text: 'Delete legacy-bastion-ec2 (or untick "SSH port 22 open"). On telemetry-node-1a and 1b tick "Managed by Systems Manager". Add a VPC Endpoint inside ops-vpc: Interface (PrivateLink) with Target Service ssm, and connect it to both telemetry nodes so they never need a public IP.' },
  { tier: 'Tier 3 · CloudWatch', text: 'Add Amazon CloudWatch, tick "Alarms enabled" and "Log aggregation", and connect it to both telemetry nodes. Then tick "CloudWatch agent / detailed monitoring" on each instance.' },
] as const;

const subnet = (id: string, position: { x: number; y: number }, cidr: string, az: string, tier: 'Public' | 'Private'): AppNode => ({
  id, type: 'containerNode', parentId: CHALLENGE_08_VPC_ID, extent: 'parent', position,
  style: { width: 320, height: tier === 'Public' ? 240 : 280 },
  data: {
    label: id, serviceType: 'subnet', securityGroupIds: [],
    config: {
      tier, purpose: tier === 'Public' ? 'General' : 'Application', cidr, az, multiAz: false, azs: [],
      mapPublicIpOnLaunch: tier === 'Public', routeTableId: `${id}-rt`, routeTableName: `${id}-rt`,
      routeTable: tier === 'Public'
        ? [{ destination: '10.80.0.0/16', target: 'local' }, { destination: '0.0.0.0/0', target: 'ops-igw' }]
        : [{ destination: '10.80.0.0/16', target: 'local' }],
    },
  },
});

const instance = (id: string, parentId: string, position: { x: number; y: number }, extra: Record<string, unknown>, notes: string): AppNode => ({
  id, type: 'serviceNode', parentId, extent: 'parent', position,
  data: { label: id, serviceType: 'ec2', securityGroupIds: [], config: { ...AWS_CATALOG.ec2.defaultConfig, instanceType: 't3.medium', count: 1, ...extra }, notes },
});

export function createChallenge08Scenario(): ChallengeScenarioGraph {
  const nodes: AppNode[] = [
    {
      id: CHALLENGE_08_CGW_ID, type: 'serviceNode', position: { x: 1000, y: 300 },
      data: { label: CHALLENGE_08_CGW_ID, serviceType: 'customer-gateway', securityGroupIds: [], config: { ...AWS_CATALOG['customer-gateway'].defaultConfig }, notes: 'Branch router at 203.0.113.10 serving 172.16.0.0/16. No tunnel exists yet.' },
    },
    {
      id: CHALLENGE_08_VPC_ID, type: 'containerNode', position: { x: 40, y: 40 }, style: { width: 880, height: 700 },
      data: { label: CHALLENGE_08_VPC_ID, serviceType: 'vpc', securityGroupIds: [], config: { cidr: '10.80.0.0/16', natGateways: 0, dataProcessedGb: 0 } },
    },
    {
      id: 'ops-igw', type: 'serviceNode', parentId: CHALLENGE_08_VPC_ID, extent: 'parent', position: { x: 340, y: 40 },
      data: { label: 'ops-igw', serviceType: 'igw', securityGroupIds: [], config: { ...AWS_CATALOG.igw.defaultConfig, attachedVpcId: CHALLENGE_08_VPC_ID } },
    },
    subnet('ops-pub-1a', { x: 30, y: 120 }, '10.80.10.0/24', 'us-east-1a', 'Public'),
    subnet('ops-priv-1a', { x: 30, y: 400 }, '10.80.1.0/24', 'us-east-1a', 'Private'),
    subnet('ops-priv-1b', { x: 430, y: 400 }, '10.80.2.0/24', 'us-east-1b', 'Private'),
    instance('legacy-bastion-ec2', 'ops-pub-1a', { x: 70, y: 90 }, { publicIp: true, sshPort22OpenToWorld: true, ssmAgentManaged: false }, 'Public jump host with SSH open to the world.'),
    instance('telemetry-node-1a', 'ops-priv-1a', { x: 70, y: 100 }, { publicIp: false, ssmAgentManaged: false, cloudWatchMonitoring: false }, 'Telemetry collector in us-east-1a. Reached only through the bastion.'),
    instance('telemetry-node-1b', 'ops-priv-1b', { x: 70, y: 100 }, { publicIp: false, ssmAgentManaged: false, cloudWatchMonitoring: false }, 'Telemetry collector in us-east-1b. Reached only through the bastion.'),
  ];
  const edge = (id: string, source: string, target: string, label: string): AppEdge => ({
    id, source, target, type: 'smoothstep', animated: true, data: { protocol: 'TCP', port: '22', label },
  });
  return {
    projectName: 'FleetWatch — Hybrid Ops Hardening',
    region: 'us-east-1',
    nodes,
    edges: [
      edge('e-ssh-1a', 'legacy-bastion-ec2', 'telemetry-node-1a', 'SSH jump'),
      edge('e-ssh-1b', 'legacy-bastion-ec2', 'telemetry-node-1b', 'SSH jump'),
    ],
    securityGroups: [],
  };
}
