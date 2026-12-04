import type { AppNode, AppEdge } from '../store/useArchStore';
import type { SecurityGroup } from '../types/architecture';
import { AWS_CATALOG } from './awsCatalog';

export type ChallengeCheck = {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
};

export type ChallengeEvaluation = {
  passed: boolean;
  score: number;
  checks: ChallengeCheck[];
};

export interface ChallengeDefinition {
  id: string;
  title: string;
  domain: string;
  difficulty: string;
  estimatedTime: string;
  sourcePattern: string;
  symptoms: string[];
  goal: string[];
  hints: { tier: string; text: string }[];
  initialNodes: AppNode[];
  initialEdges: AppEdge[];
  initialSecurityGroups: SecurityGroup[];
}

const onPremSg: SecurityGroup = {
  id: 'sg-onprem-dns',
  name: 'sg-onprem-dns',
  description: 'On-prem simulated DNS/app host security group',
  rules: [
    { id: 'sgop-1', direction: 'inbound', protocol: 'TCP', portRange: '53', sourceOrDest: '10.20.0.0/16', description: 'DNS TCP from AWS VPC (too broad but present)' },
    { id: 'sgop-2', direction: 'inbound', protocol: 'UDP', portRange: '53', sourceOrDest: '10.20.0.0/16', description: 'DNS UDP from AWS VPC' },
    { id: 'sgop-3', direction: 'inbound', protocol: 'ICMP', portRange: 'ALL', sourceOrDest: '10.20.0.0/16', description: 'ICMP from AWS VPC' },
    { id: 'sgop-4', direction: 'outbound', protocol: 'ALL', portRange: 'ALL', sourceOrDest: '0.0.0.0/0', description: 'Allow all outbound (overly permissive)' },
  ],
};

const awsAppSg: SecurityGroup = {
  id: 'sg-aws-app',
  name: 'sg-aws-app',
  description: 'AWS app instance security group',
  rules: [
    { id: 'sgaws-1', direction: 'inbound', protocol: 'TCP', portRange: '443', sourceOrDest: '192.168.10.0/24', description: 'App HTTPS from on-prem' },
    { id: 'sgaws-2', direction: 'inbound', protocol: 'ICMP', portRange: 'ALL', sourceOrDest: '192.168.10.0/24', description: 'ICMP from on-prem' },
    { id: 'sgaws-3', direction: 'outbound', protocol: 'ALL', portRange: 'ALL', sourceOrDest: '0.0.0.0/0', description: 'Allow all outbound (should be scoped)' },
  ],
};

const resolverSg: SecurityGroup = {
  id: 'sg-r53-resolver',
  name: 'sg-r53-resolver',
  description: 'Security group for Route 53 Resolver endpoints',
  rules: [
    // Intentionally broken/too open starting state; user must scope to 192.168.10.0/24 (and/or needed peer CIDR)
    { id: 'sgr-1', direction: 'inbound', protocol: 'TCP', portRange: '53', sourceOrDest: '0.0.0.0/0', description: 'DNS TCP (too open)' },
    { id: 'sgr-2', direction: 'inbound', protocol: 'UDP', portRange: '53', sourceOrDest: '0.0.0.0/0', description: 'DNS UDP (too open)' },
    { id: 'sgr-3', direction: 'outbound', protocol: 'ALL', portRange: 'ALL', sourceOrDest: '0.0.0.0/0', description: 'Allow all outbound (too open)' },
  ],
};

export const CHALLENGE_SAA_02: ChallengeDefinition = {
  id: 'saa-02-hybrid-dns-reachability',
  title: 'Hybrid DNS Blackhole: Fix Cross-Environment Resolution',
  domain: 'Design Resilient Architectures (Domain 1) & Design Secure Architectures (Domain 2)',
  difficulty: 'Intermediate-Advanced',
  estimatedTime: '20–25 mins',
  sourcePattern:
    'Inspired by the AWS Hybrid DNS mini-project (two-way private DNS resolution across a simulated on-premises network and an AWS VPC using Route 53 Resolver Inbound/Outbound Endpoints, forwarding rules, VPC routing, Security Groups, and NACLs).',
  symptoms: [
    'Symmetric Route Blackhole: Ping and TCP traffic between 192.168.10.50 and 10.20.1.25 fail because route tables on one or both sides lack the peering destination CIDR.',
    'On-Prem Cannot Resolve AWS Private DNS: Querying app.aws.corpgrid.internal from on-premises fails because no Route 53 Inbound Resolver Endpoint exposes the AWS Private Hosted Zone to on-prem resolvers.',
    'AWS Cannot Resolve On-Prem Private DNS: Querying corp.corpgrid.internal from aws-app-ec2 fails because no Route 53 Outbound Resolver Endpoint + forwarding rule routes queries for corp.corpgrid.internal to 192.168.10.50.',
    'Single-AZ Resolver Risk: A single-AZ resolver endpoint creates an availability single point of failure; production Route 53 Resolver endpoints require Multi-AZ ENIs across at least 2 AZs.',
    'Stateless NACL Return-Traffic Drop: Even when DNS port 53 is allowed, stateless NACL rules without ephemeral ports (1024–65535) or application ports drop return packets.',
  ],
  goal: [
    'Bidirectional VPC Peering Routes: onprem-rt routes 10.20.0.0/16 via peering-onprem-aws; aws-priv-rt routes 192.168.10.0/24 via peering-onprem-aws.',
    'Multi-AZ Route 53 Inbound Resolver Endpoint: direction inbound, spanning >=2 subnets across 2 distinct AZs (aws-priv-1a us-east-1a, aws-priv-1b us-east-1b) in aws-app-vpc, allowing TCP/UDP 53 from 192.168.10.0/24.',
    'Multi-AZ Route 53 Outbound Resolver Endpoint + Forwarding Rule: direction outbound, spanning >=2 subnets across 2 distinct AZs in aws-app-vpc, with forwarding rule corp.corpgrid.internal -> 192.168.10.50.',
    'Stateless NACL & Stateful Security Group Alignment: restricted-nacl allows inbound/outbound TCP/UDP 53 AND ephemeral ports 1024-65535 for 192.168.10.0/24 and does not block required cross-VPC traffic; resolver/app SGs avoid 0.0.0.0/0 for internal hybrid DNS/app traffic.',
  ],
  hints: [
    { tier: 'Tier 1', text: 'Fix peering route tables first. Layer 3 must work before DNS can cross the VPC peering connection: add 10.20.0.0/16 -> peering-onprem-aws on onprem-rt and 192.168.10.0/24 -> peering-onprem-aws on aws-priv-rt.' },
    { tier: 'Tier 2', text: 'Add Multi-AZ Route 53 Resolver Endpoints. Inbound endpoint (on-prem -> AWS PHZ) must have ENIs in aws-priv-1a and aws-priv-1b (us-east-1a/us-east-1b): drop it in one subnet and tick the other under "ENIs in subnets". Attach a security group that allows TCP and UDP 53 from 192.168.10.0/24. Outbound endpoint (AWS -> on-prem DNS) also needs 2 AZs and a forwarding rule for corp.corpgrid.internal to 192.168.10.50.' },
    { tier: 'Tier 3', text: 'Fix stateless NACL return traffic and scope SGs. NACLs evaluate every packet direction independently: allow TCP/UDP 53 and ephemeral ports 1024-65535 inbound AND outbound for 192.168.10.0/24. Then tighten resolver/app Security Groups to the peer CIDR / resolver SGs instead of 0.0.0.0/0.' },
  ],
  initialSecurityGroups: [onPremSg, awsAppSg, resolverSg],
  initialNodes: [
    // On-prem simulated network (VPC container)
    {
      id: 'onprem-sim-vpc',
      type: 'containerNode',
      position: { x: 40, y: 80 },
      style: { width: 520, height: 430 },
      data: {
        label: 'Simulated On-Premises Network',
        serviceType: 'vpc',
        config: { cidr: '192.168.10.0/24', natGateways: 0, dataProcessedGb: 0, role: 'on-premises' },
        securityGroupIds: [],
      },
    },
    {
      id: 'onprem-subnet-a',
      type: 'containerNode',
      parentId: 'onprem-sim-vpc',
      extent: 'parent',
      position: { x: 30, y: 90 },
      style: { width: 450, height: 300 },
      data: {
        label: 'onprem-subnet-a',
        serviceType: 'subnet',
        config: {
          tier: 'Private',
          cidr: '192.168.10.0/28',
          az: 'us-east-1a',
          mapPublicIpOnLaunch: false,
          role: 'on-premises',
          routeTableName: 'onprem-rt',
          routeTable: [
            { destination: '192.168.10.0/24', target: 'local' },
            // BROKEN: missing route to 10.20.0.0/16 via peering-onprem-aws
          ],
        },
        securityGroupIds: [],
      },
    },
    {
      id: 'onprem-dns-server',
      type: 'serviceNode',
      parentId: 'onprem-subnet-a',
      extent: 'parent',
      position: { x: 120, y: 100 },
      data: {
        label: 'On-Prem DNS & App Host',
        serviceType: 'onprem-host',
        config: {
          privateIp: '192.168.10.50',
          services: ['dns-forwarder', 'corp-app'],
          forwardsDnsFor: 'aws.corpgrid.internal',
        },
        securityGroupIds: ['sg-onprem-dns'],
        notes: 'Simulated on-premises DNS forwarder and app server (corp.corpgrid.internal).',
      },
    },

    // AWS application VPC
    {
      id: 'aws-app-vpc',
      type: 'containerNode',
      position: { x: 700, y: 40 },
      style: { width: 980, height: 620 },
      data: {
        label: 'AWS Application VPC',
        serviceType: 'vpc',
        config: { cidr: '10.20.0.0/16', natGateways: 0, dataProcessedGb: 0, role: 'aws-vpc' },
        securityGroupIds: [],
      },
    },
    {
      id: 'aws-priv-1a',
      type: 'containerNode',
      parentId: 'aws-app-vpc',
      extent: 'parent',
      position: { x: 30, y: 90 },
      style: { width: 430, height: 480 },
      data: {
        label: 'aws-priv-1a',
        serviceType: 'subnet',
        config: {
          tier: 'Private',
          cidr: '10.20.1.0/24',
          az: 'us-east-1a',
          mapPublicIpOnLaunch: false,
          routeTableName: 'aws-priv-rt',
          routeTable: [
            { destination: '10.20.0.0/16', target: 'local' },
            // BROKEN: missing route to 192.168.10.0/24 via peering-onprem-aws
          ],
        },
        securityGroupIds: [],
      },
    },
    {
      id: 'aws-priv-1b',
      type: 'containerNode',
      parentId: 'aws-app-vpc',
      extent: 'parent',
      position: { x: 500, y: 90 },
      style: { width: 430, height: 480 },
      data: {
        label: 'aws-priv-1b',
        serviceType: 'subnet',
        config: {
          tier: 'Private',
          cidr: '10.20.2.0/24',
          az: 'us-east-1b',
          mapPublicIpOnLaunch: false,
          routeTableName: 'aws-priv-rt',
          routeTable: [
            { destination: '10.20.0.0/16', target: 'local' },
            // BROKEN: missing route to 192.168.10.0/24 via peering-onprem-aws
          ],
        },
        securityGroupIds: [],
      },
    },
    {
      id: 'aws-app-ec2',
      type: 'serviceNode',
      parentId: 'aws-priv-1a',
      extent: 'parent',
      position: { x: 110, y: 70 },
      data: {
        label: 'AWS App Instance',
        serviceType: 'ec2',
        config: {
          ...AWS_CATALOG.ec2.defaultConfig,
          instanceType: 't3.micro',
          count: 1,
          os: 'Linux',
          privateIp: '10.20.1.25',
        },
        securityGroupIds: ['sg-aws-app'],
        notes: 'Private app workload that must resolve corp.corpgrid.internal via outbound resolver.',
      },
    },
    {
      id: 'restricted-nacl',
      type: 'serviceNode',
      parentId: 'aws-priv-1a',
      extent: 'parent',
      position: { x: 95, y: 260 },
      data: {
        label: 'restricted-nacl',
        serviceType: 'nacl',
        config: {
          attachedSubnetId: 'aws-priv-1a',
          rules: [
            { id: 'n1', direction: 'inbound', protocol: 'TCP/UDP', portRange: '53', cidr: '192.168.10.0/24', action: 'ALLOW', description: 'DNS from on-prem' },
            { id: 'n2', direction: 'outbound', protocol: 'TCP/UDP', portRange: '53', cidr: '192.168.10.0/24', action: 'ALLOW', description: 'DNS to on-prem' },
            // BROKEN: missing ephemeral ports 1024-65535 inbound/outbound for return traffic
            { id: 'n3', direction: 'inbound', protocol: 'ALL', portRange: 'ALL', cidr: '0.0.0.0/0', action: 'DENY', description: 'Deny other inbound (drops return traffic)' },
            { id: 'n4', direction: 'outbound', protocol: 'ALL', portRange: 'ALL', cidr: '0.0.0.0/0', action: 'DENY', description: 'Deny other outbound (drops return traffic)' },
          ],
        },
        securityGroupIds: [],
        notes: 'Stateless NACL attached to aws-priv-1a. Missing ephemeral return ports.',
      },
    },
    {
      id: 'aws-private-hosted-zone',
      type: 'serviceNode',
      parentId: 'aws-app-vpc',
      extent: 'parent',
      position: { x: 700, y: 10 },
      data: {
        label: 'aws.corpgrid.internal (PHZ)',
        serviceType: 's3', // visual placeholder; PHZ is represented as metadata/config for the challenge
        config: {
          ...AWS_CATALOG.s3.defaultConfig,
          storageGb: 0,
          putRequestsThousands: 0,
          getRequestsThousands: 0,
          note: 'Private Hosted Zone representation',
          zoneName: 'aws.corpgrid.internal',
          associatedVpc: 'aws-app-vpc',
          record: 'app.aws.corpgrid.internal -> 10.20.1.25',
        },
        securityGroupIds: [],
        notes: 'Private Hosted Zone representation for app.aws.corpgrid.internal associated with aws-app-vpc.',
      },
    },

    // VPC peering connection (exists but routes missing)
    {
      id: 'peering-onprem-aws',
      type: 'serviceNode',
      position: { x: 560, y: 260 },
      data: {
        label: 'peering-onprem-aws',
        serviceType: 'vpc-peering',
        config: {
          requesterVpcId: 'onprem-sim-vpc',
          accepterVpcId: 'aws-app-vpc',
          status: 'active',
        },
        securityGroupIds: [],
        notes: 'Peering exists, but both sides are missing route table entries.',
      },
    },
  ],
  initialEdges: [
    { id: 'e-onprem-dns', source: 'onprem-dns-server', target: 'peering-onprem-aws', type: 'smoothstep', animated: true, data: { protocol: 'DNS', port: '53', label: 'DNS query (fails: no route/resolver)' } },
    { id: 'e-aws-app', source: 'aws-app-ec2', target: 'peering-onprem-aws', type: 'smoothstep', animated: true, data: { protocol: 'ICMP/TCP', port: '—', label: 'App/DNS traffic (fails)' } },
  ],
};
