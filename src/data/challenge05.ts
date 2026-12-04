import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_05_ID = 'saa-05-edge-identity-federation-security';

export const CHALLENGE_05_METADATA = {
  id: CHALLENGE_05_ID,
  title: 'Zero-Trust Edge & Federation: Eliminate Static Keys and Public Origin Exposure',
  domain: 'Design Secure Architectures (Domain 1, 30% exam weight)',
  difficulty: 'Intermediate-Advanced',
  estimatedTime: '20–25 mins',
  sourcePattern:
    'Inspired by the Web Identity Federation (WEBIDF) mini-project and SAA-C03 Domain 1 patterns: MediaVault, a web and mobile media portal, launched in a hurry with static IAM keys, a publicly readable S3 bucket and an unprotected API origin. Replace them with Cognito Identity Pools + STS temporary credentials, CloudFront + OAC + AWS WAF, and Secrets Manager + KMS.',
} as const;

export const CHALLENGE_05_SYMPTOMS = [
  {
    title: 'Hardcoded Static IAM Access Keys (AdministratorAccess)',
    text: 'Embedding or distributing long-lived IAM user keys (AKIA…) violates least privilege and allows total account takeover if leaked.',
  },
  {
    title: 'Publicly Readable Private S3 Bucket',
    text: 'Block Public Access is disabled and a wildcard bucket policy exposes private user media directly, without CloudFront OAC or temporary scoped credentials.',
  },
  {
    title: 'Unprotected Public HTTP Origin (No WAF / TLS Edge)',
    text: 'backend-api-ec2 is exposed directly to internet bots, SQL injection and volumetric L7 floods without CloudFront TLS termination or AWS WAF inspection.',
  },
  {
    title: 'Hardcoded Database Credentials & Unencrypted Storage',
    text: 'Database passwords live in plaintext application config instead of AWS Secrets Manager with automatic rotation, and RDS/S3 lack KMS encryption at rest.',
  },
  {
    title: 'Missing Identity Federation & Temporary Credentials',
    text: 'External/mobile users cannot authenticate via an identity provider (Google/OIDC/Cognito User Pool) and exchange tokens through a Cognito Identity Pool + STS for short-lived, scoped IAM role credentials.',
  },
] as const;

export const CHALLENGE_05_GOALS = [
  'Federation, zero static keys: remove legacy-app-iam-user from the application flow. Connect a Cognito Identity Pool (optionally behind a User Pool) to web-mobile-spa, and to a Web Identity IAM role (federated-media-reader-role) with a scoped, non-admin policy. Give backend-api-ec2 an EC2 instance-profile role (backend-api-role) instead of keys.',
  'Edge protection: put CloudFront in front of private-media-bucket with HTTPS enforced and Origin Access Control enabled, attach an AWS WAF Web ACL with managed or rate-based rules, and stop exposing backend-api-ec2 directly (route it through the protected distribution, or give it no public IP).',
  'Private origin: private-media-bucket has Block Public Access on and no public wildcard bucket policy.',
  'Secrets and encryption: AWS Secrets Manager (auto-rotation on) connects to backend-api-ec2 and users-rds-db and the hardcoded password flag is cleared. A customer managed KMS key encrypts both private-media-bucket (SSE-KMS) and users-rds-db.',
] as const;

export const CHALLENGE_05_HINTS = [
  {
    tier: 'Tier 1 · Roles instead of keys',
    text: 'Delete legacy-app-iam-user (it has AdministratorAccess and static keys). Add a Cognito Identity Pool and connect it to web-mobile-spa (a User Pool in between is a good fit for sign-in), then add an IAM Role with Role Type "Web Identity (Cognito)" and a scoped policy, and connect the identity pool to it. Add a second IAM Role with Role Type "EC2 Instance Profile", connect it to backend-api-ec2 and tick "IAM instance profile attached" on the instance.',
  },
  {
    tier: 'Tier 2 · CloudFront OAC + WAF + Block Public Access',
    text: 'Add a CloudFront distribution connected to private-media-bucket: set Viewer Protocol Policy to redirect-to-https and tick Origin Access Control. Add an AWS WAF Web ACL (managed groups and/or rate-based rule) and connect it to the distribution. On the bucket, tick Block Public Access and replace the PublicReadGetObject (*) policy with "CloudFront OAC only". Also connect the distribution to backend-api-ec2 (or remove its public IP) so the API is not exposed directly.',
  },
  {
    tier: 'Tier 3 · Secrets Manager + KMS',
    text: 'Add AWS Secrets Manager with automatic rotation on and connect it to both backend-api-ec2 and users-rds-db, then untick "DB password hardcoded" on the instance. Add a Customer managed KMS key, connect it to private-media-bucket and users-rds-db, set the bucket Encryption to SSE-KMS and tick "Encrypted at rest" on the database.',
  },
] as const;

export function createChallenge05Scenario(): ChallengeScenarioGraph {
  const nodes: AppNode[] = [
    {
      id: 'web-mobile-spa',
      type: 'serviceNode',
      position: { x: 60, y: 280 },
      data: {
        label: 'web-mobile-spa',
        serviceType: 'client',
        config: { platform: 'Web + Mobile SPA' },
        securityGroupIds: [],
        notes: 'MediaVault single-page app and mobile client. It currently ships with static IAM keys and reads S3 directly.',
      },
    },
    {
      id: 'legacy-app-iam-user',
      type: 'serviceNode',
      position: { x: 60, y: 40 },
      data: {
        label: 'legacy-app-iam-user',
        serviceType: 'iam-user',
        config: { hasStaticAccessKeys: true, policy: 'AdministratorAccess' },
        securityGroupIds: [],
        notes: 'Long-lived AKIA… keys with AdministratorAccess, embedded in the SPA and on the API server.',
      },
    },
    {
      id: 'private-media-bucket',
      type: 'serviceNode',
      position: { x: 560, y: 40 },
      data: {
        label: 'private-media-bucket',
        serviceType: 's3',
        config: {
          ...AWS_CATALOG.s3.defaultConfig,
          storageGb: 2000,
          publicAccessBlock: false,
          bucketPolicy: 'PublicReadGetObject (*)',
          encryption: 'none',
        },
        securityGroupIds: [],
        notes: 'Private user media, but Block Public Access is off and a public-read wildcard policy is attached.',
      },
    },
    {
      id: 'backend-api-ec2',
      type: 'serviceNode',
      position: { x: 560, y: 280 },
      data: {
        label: 'backend-api-ec2',
        serviceType: 'ec2',
        config: {
          ...AWS_CATALOG.ec2.defaultConfig,
          instanceType: 't3.medium',
          count: 2,
          publicIp: true,
          hardcodedDbPassword: true,
          iamRoleAttached: false,
        },
        securityGroupIds: [],
        notes: 'Public IP, open to 0.0.0.0/0 on HTTP 80, no CloudFront and no WAF. DB password is hardcoded in config.',
      },
    },
    {
      id: 'users-rds-db',
      type: 'serviceNode',
      position: { x: 560, y: 520 },
      data: {
        label: 'users-rds-db',
        serviceType: 'rds',
        config: { ...AWS_CATALOG.rds.defaultConfig, engine: 'MySQL', encryptedAtRest: false },
        securityGroupIds: [],
        notes: 'User database, not encrypted at rest, receiving hardcoded credentials.',
      },
    },
  ];

  const edge = (id: string, source: string, target: string, protocol: string, port: string, label: string): AppEdge => ({
    id,
    source,
    target,
    type: 'smoothstep',
    animated: true,
    data: { protocol, port, label },
  });

  return {
    projectName: 'MediaVault — Zero-Trust Refactor',
    region: 'us-east-1',
    nodes,
    edges: [
      edge('e-key-spa', 'legacy-app-iam-user', 'web-mobile-spa', 'HTTPS', '443', 'Static keys shipped to client'),
      edge('e-key-ec2', 'legacy-app-iam-user', 'backend-api-ec2', 'HTTPS', '443', 'Static keys in server config'),
      edge('e-spa-s3', 'web-mobile-spa', 'private-media-bucket', 'S3 API', '443', 'Public S3 access'),
      edge('e-spa-ec2', 'web-mobile-spa', 'backend-api-ec2', 'HTTP', '80', 'Plain HTTP to public IP'),
      edge('e-ec2-rds', 'backend-api-ec2', 'users-rds-db', 'TCP', '3306', 'Hardcoded DB credentials'),
    ],
    securityGroups: [],
  };
}
