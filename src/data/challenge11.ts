import type { AppEdge, AppNode } from '../store/useArchStore';
import type { NaclRule, SecurityGroup } from '../types/architecture';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_11_ID = 'daily-03-silent-packet-drop-sg-vs-nacl';
export const CHALLENGE_11_ADMIN_CIDR = '203.0.113.10/32';
export const CHALLENGE_11_ADMIN_IP = '203.0.113.10';
export const CHALLENGE_11_USER_IP = '198.51.100.25';

export const CHALLENGE_11_METADATA = {
  id: CHALLENGE_11_ID,
  title: 'Day 3: The Silent Packet Drop — Security Groups vs. NACLs',
  domain: 'Design Secure Architectures',
  difficulty: 'Intermediate',
  estimatedTime: '15–20 mins',
  sourcePattern:
    'A public EC2 web server (t3.micro) runs Apache on port 80 in a public subnet with a valid route to the Internet Gateway. Its Security Group is correct, yet users time out on HTTP and admins cannot SSH. Nothing is logged because the drops happen silently at the subnet Network ACL. Debug it by reading rules in evaluation order and remembering that NACLs are stateless while Security Groups are stateful.',
} as const;

export const CHALLENGE_11_SYMPTOMS = [
  { title: 'HTTP Times Out', text: 'Browsers hit http://<public-ip> and hang until they time out, even though the Security Group allows TCP 80 from 0.0.0.0/0.' },
  { title: 'SSH Times Out', text: 'Admins on 203.0.113.10 cannot SSH in, although the Security Group allows TCP 22 from exactly that address.' },
  { title: 'A Blanket Deny Wins', text: 'Inbound NACL rule 100 denies all traffic. NACL rules are checked from the lowest number up and the first match wins, so the allow rules at 200 and 210 are never reached.' },
  { title: 'Return Packets Cannot Leave', text: 'The only outbound NACL rule allows TCP 80. NACLs are stateless, so responses to clients leave from ephemeral ports (1024-65535) and are dropped.' },
] as const;

export const CHALLENGE_11_GOALS = [
  'Make the inbound NACL let HTTP (TCP 80) and SSH (TCP 22) through: remove the blanket deny or renumber it so it comes after the allow rules.',
  'Make the outbound NACL allow ephemeral return ports 1024-65535 so responses can leave the subnet.',
  'Keep SSH restricted to the admin address 203.0.113.10/32 in the Security Group instead of opening it to 0.0.0.0/0.',
  'Pass the simulated HTTP and SSH traffic traces end to end.',
] as const;

export const CHALLENGE_11_HINTS = [
  { tier: 'Tier 1 · Who drops the packet?', text: 'Trace the path in order: route to the IGW, then the subnet NACL, then the instance Security Group. The Security Group and the route are already correct, so look at the NACL attached to the subnet. The live trace meters show which hop drops each flow.' },
  { tier: 'Tier 2 · Rule order and statelessness', text: 'Select the NACL and read the Rule # of every inbound rule. The lowest number is evaluated first and the first match decides, so DENY ALL at 100 hides the allows at 200 and 210. Also remember a NACL does not remember connections: the reply leaves from an ephemeral port, so the outbound side needs its own rule.' },
  { tier: 'Tier 3 · The fix', text: 'Inbound: delete rule 100, or change its number to something above 210 (for example 300). Outbound: add an ALLOW TCP rule for ports 1024-65535 to 0.0.0.0/0 (for example rule 110). Leave the Security Group SSH rule at 203.0.113.10/32. Security Groups are stateful, so they never need that return rule.' },
] as const;

const SUBNET_ID = 'web-public-subnet';
const VPC_ID = 'web-vpc';

export function createChallenge11SecurityGroups(): SecurityGroup[] {
  return [
    {
      id: 'sg-web',
      name: 'web-sg',
      vpcId: VPC_ID,
      description: 'Apache web server',
      rules: [
        { id: 'web-http', direction: 'inbound', protocol: 'TCP', portRange: '80', sourceOrDest: '0.0.0.0/0', description: 'HTTP from anywhere' },
        { id: 'web-ssh', direction: 'inbound', protocol: 'TCP', portRange: '22', sourceOrDest: CHALLENGE_11_ADMIN_CIDR, description: 'SSH from the admin workstation only' },
        { id: 'web-out', direction: 'outbound', protocol: 'ALL', portRange: 'ALL', sourceOrDest: '0.0.0.0/0', description: 'All outbound' },
      ],
    },
  ];
}

export function createChallenge11Nacl(): NaclRule[] {
  return [
    { id: 'in-100', ruleNumber: 100, direction: 'inbound', protocol: 'ALL', portRange: 'ALL', cidr: '0.0.0.0/0', action: 'DENY', description: 'Deny all traffic' },
    { id: 'in-200', ruleNumber: 200, direction: 'inbound', protocol: 'TCP', portRange: '80', cidr: '0.0.0.0/0', action: 'ALLOW', description: 'HTTP' },
    { id: 'in-210', ruleNumber: 210, direction: 'inbound', protocol: 'TCP', portRange: '22', cidr: '0.0.0.0/0', action: 'ALLOW', description: 'SSH' },
    { id: 'out-100', ruleNumber: 100, direction: 'outbound', protocol: 'TCP', portRange: '80', cidr: '0.0.0.0/0', action: 'ALLOW', description: 'HTTP responses' },
  ];
}

export function createChallenge11Scenario(): ChallengeScenarioGraph {
  const nodes: AppNode[] = [
    {
      id: VPC_ID, type: 'containerNode', position: { x: 40, y: 40 }, style: { width: 720, height: 420 },
      data: { label: 'web-vpc', serviceType: 'vpc', securityGroupIds: [], config: { cidr: '172.16.0.0/16', natGateways: 0, dataProcessedGb: 0 } },
    },
    {
      id: 'web-igw', type: 'serviceNode', parentId: VPC_ID, extent: 'parent', position: { x: 560, y: 40 },
      data: { label: 'web-igw', serviceType: 'igw', securityGroupIds: [], config: { ...AWS_CATALOG.igw.defaultConfig, attachedVpcId: VPC_ID } },
    },
    {
      id: SUBNET_ID, type: 'containerNode', parentId: VPC_ID, extent: 'parent', position: { x: 30, y: 90 }, style: { width: 500, height: 290 },
      data: {
        label: 'web-public-subnet', serviceType: 'subnet', securityGroupIds: [],
        config: {
          tier: 'Public', purpose: 'Web', cidr: '172.16.1.0/24', az: 'us-east-1a', multiAz: false, azs: [], mapPublicIpOnLaunch: true,
          routeTable: [{ destination: '172.16.0.0/16', target: 'local' }, { destination: '0.0.0.0/0', target: 'igw' }],
        },
      },
    },
    {
      id: 'web-server', type: 'serviceNode', parentId: SUBNET_ID, extent: 'parent', position: { x: 40, y: 80 },
      data: {
        label: 'web-server', serviceType: 'ec2', securityGroupIds: ['sg-web'],
        config: { ...AWS_CATALOG.ec2.defaultConfig, instanceType: 't3.micro', count: 1, publicIp: true },
        notes: 'Apache on TCP 80. Public IP assigned.',
      },
    },
    {
      id: 'web-nacl', type: 'serviceNode', parentId: SUBNET_ID, extent: 'parent', position: { x: 280, y: 80 },
      data: {
        label: 'web-nacl', serviceType: 'nacl', securityGroupIds: [],
        config: { attachedSubnetId: SUBNET_ID, rules: createChallenge11Nacl() },
        notes: 'Stateless subnet firewall. Evaluated by rule number, lowest first.',
      },
    },
  ];
  return { projectName: 'Silent Packet Drop — SG vs NACL', region: 'us-east-1', nodes, edges: [] as AppEdge[], securityGroups: createChallenge11SecurityGroups() };
}
