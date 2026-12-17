import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_14_ID = 'daily-06-iam-least-privilege-no-hardcoded-keys';
export const ROOT_ID = 'aws-root-account';
export const BACKUP_EC2_ID = 'backup-worker';
export const BACKUP_BUCKET_ID = 'prod-db-backups';
export const DEV_USERS = ['ali', 'omar'] as const;
export const OPS_USERS = ['sara', 'mona'] as const;
export const BACKUP_ARN = 'arn:aws:s3:::prod-db-backups/*';
export const BACKUP_ROLE_POLICY = 'Scoped: s3:PutObject on prod-db-backups/*';

export const CHALLENGE_14_METADATA = {
  id: CHALLENGE_14_ID,
  title: 'Day 6: Eliminating Hardcoded Keys & Enforcing IAM Least Privilege',
  domain: 'Design Secure Architectures (IAM)',
  difficulty: 'Intermediate',
  estimatedTime: '15–20 mins',
  sourcePattern:
    'A security review found three critical IAM findings. The root account has no MFA and is used for daily admin work. Four engineers (ali, omar, sara, mona) each hold direct permissions instead of getting them through groups. And an EC2 backup worker writes to s3://prod-db-backups with long-lived IAM user access keys stored on its disk.',
} as const;

export const CHALLENGE_14_SYMPTOMS = [
  { title: 'Root Without MFA', text: 'The AWS account root user has no MFA device and is used for everyday administration. Root cannot be restricted by IAM policies, so one phished password means total account loss.' },
  { title: 'Permissions Attached to People', text: 'Four IAM users sit ungrouped with direct policies. When someone changes team, each user must be edited by hand and access drifts. Ali and Omar only need S3; Sara and Mona only need EC2.' },
  { title: 'Static Keys on Disk', text: 'backup-worker authenticates to S3 with an AccessKey (AKIA…) stored on its disk. Keys never expire, leak through AMIs, snapshots and backups, and must be rotated by hand.' },
] as const;

export const CHALLENGE_14_GOALS = [
  'Turn MFA on for the root user and stop using it for regular operations (use IAM identities for daily work and keep root for break-glass tasks only).',
  'Create two IAM Groups, Developers and Operations, attach a scoped policy to each (S3 for developers, EC2 for operations), and make ali and omar members of Developers and sara and mona members of Operations.',
  'Remove direct policies from the individual users: permissions must arrive through their group.',
  'Remove the static AccessKey from backup-worker and attach an IAM Role (EC2 instance profile trust) whose only permission is s3:PutObject on arn:aws:s3:::prod-db-backups/*.',
] as const;

export const CHALLENGE_14_HINTS = [
  { tier: 'Tier 1 · Who is the principal?', text: 'Root is the account owner and cannot be limited by IAM. Protect it with MFA and stop using it daily. Humans get IAM users (or SSO) in groups; applications on AWS get roles.' },
  { tier: 'Tier 2 · Groups, not user policies', text: 'Add two IAM Group nodes named Developers and Operations. Give Developers a policy for S3 (for example "Custom: S3 read/write on app buckets") and Operations an EC2 policy. On each user set "Member of IAM group" and set the user\'s own Attached Policy to None.' },
  { tier: 'Tier 3 · Replace the key with a role', text: 'Select the edge from backup-worker to prod-db-backups and change "Credential used" from AccessKey to IAM Role. Add an IAM Role node with role type "EC2 Instance Profile" and policy "Scoped: s3:PutObject on prod-db-backups/*", connect it to backup-worker, and tick "IAM instance profile attached" on the instance. A role hands out temporary credentials that rotate automatically.' },
] as const;

export function createChallenge14Scenario(): ChallengeScenarioGraph {
  const user = (id: string, x: number, y: number): AppNode => ({
    id, type: 'serviceNode', position: { x, y },
    data: { label: id, serviceType: 'iam-user', securityGroupIds: [], config: { hasStaticAccessKeys: false, policy: 'AdministratorAccess', groupId: '' }, notes: 'Has a policy attached directly to the user.' },
  });
  const nodes: AppNode[] = [
    { id: ROOT_ID, type: 'serviceNode', position: { x: 40, y: 20 }, data: { label: 'AWS Root Account', serviceType: 'iam-root', securityGroupIds: [], config: { ...AWS_CATALOG['iam-root'].defaultConfig, mfaEnabled: false, usedForDailyAdmin: true }, notes: 'Account owner. No MFA, used for daily admin tasks.' } },
    user('ali', 40, 160), user('omar', 40, 300), user('sara', 40, 440), user('mona', 40, 580),
    {
      id: BACKUP_EC2_ID, type: 'serviceNode', position: { x: 420, y: 300 },
      data: { label: BACKUP_EC2_ID, serviceType: 'ec2', securityGroupIds: [], config: { ...AWS_CATALOG.ec2.defaultConfig, instanceType: 't3.small', count: 1, iamRoleAttached: false }, notes: 'Nightly DB backup job. IAM user keys are stored in ~/.aws/credentials.' },
    },
    {
      id: BACKUP_BUCKET_ID, type: 'serviceNode', position: { x: 760, y: 300 },
      data: { label: BACKUP_BUCKET_ID, serviceType: 's3', securityGroupIds: [], config: { ...AWS_CATALOG.s3.defaultConfig, storageGb: 800, publicAccessBlock: true }, notes: 'Production database backups.' },
    },
  ];
  const edges: AppEdge[] = [
    { id: 'e-backup-s3', source: BACKUP_EC2_ID, target: BACKUP_BUCKET_ID, data: { protocol: 'HTTPS', port: '443', label: '🔑 AccessKey', credential: 'AccessKey' } },
  ];
  return { projectName: 'IAM Least Privilege — Keys, Groups & MFA', region: 'us-east-1', nodes, edges, securityGroups: [] };
}
