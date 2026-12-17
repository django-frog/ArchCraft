import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_17_ID = 'daily-09-defense-in-depth-waf-kms-secrets-detection';
export const VPC_ID_17 = 'prod-vpc';
export const ALB_17 = 'prod-alb';
export const EC2_17 = 'app-server';
export const RDS_17 = 'prod-db';
export const S3_17 = 'customer-pii-bucket';
export const EBS_17 = 'app-data-volume';

export const CHALLENGE_17_METADATA = {
  id: CHALLENGE_17_ID,
  title: 'Day 9: Defense-in-Depth — WAF, KMS, Secrets Manager & Threat Detection',
  domain: 'Design Secure Architectures (defense in depth)',
  difficulty: 'Advanced',
  estimatedTime: '20 mins',
  sourcePattern:
    'A production stack (public ALB → EC2 in private subnets → RDS, plus an S3 bucket of customer PII) works but has no layered defense. Harden it against OWASP Layer 7 attacks, credential exposure and unencrypted storage, and add threat detection so attacks are noticed and investigated.',
} as const;

export const CHALLENGE_17_SYMPTOMS = [
  { title: 'Open Front Door', text: 'The public ALB forwards every request to the app. Nothing filters SQL injection or other OWASP Top 10 payloads, and there is no DDoS-aware layer or end-user authentication.' },
  { title: 'DB Password in App Config', text: 'The EC2 app has the RDS password hardcoded in its configuration. Anyone with read access to the instance, an AMI or the repo has the database credentials, and it is never rotated.' },
  { title: 'Unencrypted Customer PII', text: 'customer-pii-bucket stores personal data with no encryption, and the EBS volume and database are not under a customer-managed key you can audit and revoke. Nobody knows whether PII is exposed.' },
  { title: 'Blind Spots', text: 'No threat detection, vulnerability scanning or investigation tooling is enabled. A compromise would go unnoticed and be hard to trace.' },
] as const;

export const CHALLENGE_17_GOALS = [
  'Perimeter: attach AWS WAF to the ALB with the managed SQL injection rule group and a custom string-match block rule, and put AWS Shield on the ALB.',
  'Identity & secrets: authenticate end users with Amazon Cognito, and replace the hardcoded RDS password with AWS Secrets Manager with automatic rotation.',
  'Encryption: create a customer managed KMS key (with rotation) and use it for the S3 bucket, the EBS volume and the RDS database; enable Amazon Macie on the S3 bucket.',
  'Detection: enable Amazon GuardDuty, Amazon Inspector and Amazon Detective.',
] as const;

export const CHALLENGE_17_HINTS = [
  { tier: 'Tier 1 · Layers, not a single wall', text: 'Defense in depth means each layer assumes the one before it failed: edge (WAF, Shield), identity (Cognito, IAM), data (KMS, Secrets Manager, Macie) and detection (GuardDuty, Inspector, Detective). Add each service, then draw an edge to the resource it protects.' },
  { tier: 'Tier 2 · Connect and configure', text: 'WAF and Shield attach to the ALB (draw an edge WAF → ALB and Shield → ALB, then tick the SQLi managed rules and the custom string-match rule on the WAF). Secrets Manager connects to the app-server with automatic rotation on; clear the "DB password hardcoded" flag on the instance. Cognito connects to the ALB (or the client) for sign-in.' },
  { tier: 'Tier 3 · One key, three resources', text: 'Add a KMS key of type "Customer managed (CMK)" with rotation on. Select the S3 bucket: Encryption SSE-KMS and KMS key = your key. Do the same for the EBS volume (Encrypted + KMS key) and the RDS instance (Encrypted at rest + KMS key). On Macie choose the S3 bucket as its monitored bucket and enable it. Then enable GuardDuty, Inspector and Detective.' },
] as const;

export function createChallenge17Scenario(): ChallengeScenarioGraph {
  const nodes: AppNode[] = [
    { id: 'end-users', type: 'serviceNode', position: { x: -240, y: 180 }, data: { label: 'end-users', serviceType: 'client', securityGroupIds: [], config: { platform: 'Web + Mobile' } } },
    { id: VPC_ID_17, type: 'containerNode', position: { x: 40, y: 40 }, style: { width: 760, height: 520 }, data: { label: VPC_ID_17, serviceType: 'vpc', securityGroupIds: [], config: { cidr: '10.0.0.0/16', natGateways: 1, dataProcessedGb: 100 } } },
    {
      id: 'public-subnet', type: 'containerNode', parentId: VPC_ID_17, extent: 'parent', position: { x: 30, y: 40 }, style: { width: 700, height: 150 },
      data: { label: 'public-subnet', serviceType: 'subnet', securityGroupIds: [], config: { tier: 'Public', purpose: 'General', cidr: '10.0.1.0/24', az: 'us-east-1a', multiAz: false, azs: [], mapPublicIpOnLaunch: true, routeTable: [{ destination: '10.0.0.0/16', target: 'local' }, { destination: '0.0.0.0/0', target: 'igw' }] } },
    },
    { id: ALB_17, type: 'serviceNode', parentId: 'public-subnet', extent: 'parent', position: { x: 260, y: 40 }, data: { label: ALB_17, serviceType: 'alb', securityGroupIds: [], config: { ...AWS_CATALOG.alb.defaultConfig, scheme: 'internet-facing' } } },
    {
      id: 'private-subnet', type: 'containerNode', parentId: VPC_ID_17, extent: 'parent', position: { x: 30, y: 230 }, style: { width: 700, height: 250 },
      data: { label: 'private-subnet', serviceType: 'subnet', securityGroupIds: [], config: { tier: 'Private', purpose: 'Application', cidr: '10.0.11.0/24', az: 'us-east-1a', multiAz: false, azs: [], mapPublicIpOnLaunch: false, routeTable: [{ destination: '10.0.0.0/16', target: 'local' }, { destination: '0.0.0.0/0', target: 'nat-gw' }] } },
    },
    { id: EC2_17, type: 'serviceNode', parentId: 'private-subnet', extent: 'parent', position: { x: 40, y: 70 }, data: { label: EC2_17, serviceType: 'ec2', securityGroupIds: [], config: { ...AWS_CATALOG.ec2.defaultConfig, instanceType: 't3.medium', count: 2, publicIp: false, hardcodedDbPassword: true }, notes: 'DB password hardcoded in app config.' } },
    { id: RDS_17, type: 'serviceNode', parentId: 'private-subnet', extent: 'parent', position: { x: 260, y: 70 }, data: { label: RDS_17, serviceType: 'rds', securityGroupIds: [], config: { ...AWS_CATALOG.rds.defaultConfig, encryptedAtRest: false, kmsKeyId: '' } } },
    { id: EBS_17, type: 'serviceNode', parentId: 'private-subnet', extent: 'parent', position: { x: 480, y: 70 }, data: { label: EBS_17, serviceType: 'ebs', securityGroupIds: [], config: { ...AWS_CATALOG.ebs.defaultConfig, encrypted: false, kmsKeyId: '' } } },
    { id: S3_17, type: 'serviceNode', position: { x: 860, y: 300 }, data: { label: S3_17, serviceType: 's3', securityGroupIds: [], config: { ...AWS_CATALOG.s3.defaultConfig, encryption: 'none', kmsKeyId: '', publicAccessBlock: true }, notes: 'Stores customer PII. Unencrypted.' } },
  ];
  const e = (id: string, source: string, target: string, protocol: string, port: string): AppEdge => ({ id, source, target, data: { protocol, port, label: `${protocol} :${port}` } });
  const edges: AppEdge[] = [e('e-users-alb', 'end-users', ALB_17, 'HTTPS', '443'), e('e-alb-app', ALB_17, EC2_17, 'HTTP', '8080'), e('e-app-db', EC2_17, RDS_17, 'TCP', '5432'), e('e-app-vol', EC2_17, EBS_17, 'TCP', '0'), e('e-app-s3', EC2_17, S3_17, 'S3 API', '443')];
  return { projectName: 'Defense in Depth — WAF, KMS, Secrets & Detection', region: 'us-east-1', nodes, edges, securityGroups: [] };
}
