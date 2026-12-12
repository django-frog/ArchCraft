import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_13_ID = 'daily-05-hardened-s3-hosting-crr-lifecycle';
export const MEDIA_BUCKET_ID = 'media-public-assets';
export const LOGS_BUCKET_ID = 'compliance-audit-logs';
export const REPLICA_BUCKET_ID = 'compliance-audit-logs-replica';
export const SOURCE_REGION = 'eu-west-1';
export const DR_REGION = 'eu-central-1';

export const CHALLENGE_13_METADATA = {
  id: CHALLENGE_13_ID,
  title: 'Day 5: Hardened S3 Hosting, Cross-Region DR & Automated Lifecycle Tiering',
  domain: 'Design Secure & Cost-Optimized Architectures (S3)',
  difficulty: 'Intermediate',
  estimatedTime: '15–20 mins',
  sourcePattern:
    'Two S3 buckets in eu-west-1 need very different postures. media-public-assets serves static web assets to the world, read-only. compliance-audit-logs must be completely private, protected from accidental deletion, replicated to eu-central-1 for disaster recovery and moved to cheaper storage classes as the logs age. Both buckets and the replica target start unconfigured.',
} as const;

export const CHALLENGE_13_SYMPTOMS = [
  { title: 'Public Site Is Down', text: 'media-public-assets has static website hosting off and its default Block Public Access still on with no bucket policy, so the website returns 403 to every visitor.' },
  { title: 'Audit Logs Exposed and Fragile', text: 'compliance-audit-logs has Block Public Access off and versioning disabled: an accidental delete or overwrite is permanent, and nothing stops a public policy from being attached.' },
  { title: 'No Disaster Recovery', text: 'Nothing replicates the audit logs out of eu-west-1. A Regional outage would take the only copy offline. The empty replica bucket in eu-central-1 is not connected to anything and has no versioning.' },
  { title: 'Logs Stay in Expensive Storage', text: 'Every log object sits in S3 Standard forever, even though logs are rarely read after the first month.' },
] as const;

export const CHALLENGE_13_GOALS = [
  'media-public-assets: enable static website hosting, turn Block Public Access off and apply a policy that allows Principal * to s3:GetObject only (never s3:* or s3:PutObject).',
  'compliance-audit-logs: turn Block Public Access on and keep the bucket policy private.',
  'Enable Versioning on both compliance-audit-logs and its eu-central-1 replica, then replicate the logs bucket to the replica (Cross-Region Replication).',
  'Add lifecycle transitions on compliance-audit-logs: Standard → Standard-IA at 30 days → Glacier Deep Archive at 90 days or later.',
] as const;

export const CHALLENGE_13_HINTS = [
  { tier: 'Tier 1 · Two buckets, two postures', text: 'Public static hosting needs three things together: website hosting on, Block Public Access off, and a bucket policy that allows public reads. Audit logs are the opposite: Block Public Access fully on. Select each bucket in the Inspector and work through its fields.' },
  { tier: 'Tier 2 · Least privilege and replication prerequisites', text: 'Pick the "PublicReadGetObject (*)" policy for the media bucket: it only allows s3:GetObject. The other public presets also grant PutObject or s3:*, which would let strangers upload or delete. For replication, turn Versioning to Enabled on BOTH the source and the destination, make sure the replica Region is eu-central-1, then choose it under "Replicate to".' },
  { tier: 'Tier 3 · Lifecycle numbers', text: 'Add two transitions to compliance-audit-logs: 30 days → Standard-IA and 90 days → Glacier Deep Archive. Standard-IA requires at least 30 days in Standard, and Deep Archive has a 180-day minimum storage charge, so it suits long-term compliance archives.' },
] as const;

export function createChallenge13Scenario(): ChallengeScenarioGraph {
  const bucket = (id: string, region: string, y: number, overrides: Record<string, unknown>, notes: string): AppNode => ({
    id, type: 'serviceNode', position: { x: 120, y },
    data: { label: id, serviceType: 's3', securityGroupIds: [], config: { ...AWS_CATALOG.s3.defaultConfig, bucketRegion: region, ...overrides }, notes },
  });
  const nodes: AppNode[] = [
    bucket(MEDIA_BUCKET_ID, SOURCE_REGION, 60, { storageGb: 50, getRequestsThousands: 2000, publicAccessBlock: true, bucketPolicy: 'None' }, 'Static web assets. Public read-only access wanted.'),
    bucket(LOGS_BUCKET_ID, SOURCE_REGION, 260, { storageGb: 500, putRequestsThousands: 500, getRequestsThousands: 5, publicAccessBlock: false, bucketPolicy: 'None' }, 'Compliance audit logs. Private, durable, replicated, tiered.'),
    bucket(REPLICA_BUCKET_ID, DR_REGION, 460, { storageGb: 0, putRequestsThousands: 0, getRequestsThousands: 0, publicAccessBlock: true }, 'Empty disaster-recovery target in eu-central-1.'),
  ];
  return { projectName: 'Hardened S3 — Hosting, DR & Lifecycle', region: SOURCE_REGION, nodes, edges: [] as AppEdge[], securityGroups: [] };
}
