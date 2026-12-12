/** S3 bucket policy presets, storage classes and lifecycle helpers shared by the inspector and the evaluators. */

export interface PolicyPreset { label: string; effect: 'Allow'; principal: '*' | 'restricted'; actions: string[] }

export const S3_POLICY_PRESETS: Record<string, PolicyPreset | null> = {
  None: null,
  'PublicReadGetObject (*)': { label: 'PublicReadGetObject (*)', effect: 'Allow', principal: '*', actions: ['s3:GetObject'] },
  'Public GetObject + PutObject (*)': { label: 'Public GetObject + PutObject (*)', effect: 'Allow', principal: '*', actions: ['s3:GetObject', 's3:PutObject'] },
  'Public full access s3:* (*)': { label: 'Public full access s3:* (*)', effect: 'Allow', principal: '*', actions: ['s3:*'] },
  'CloudFront OAC only': { label: 'CloudFront OAC only', effect: 'Allow', principal: 'restricted', actions: ['s3:GetObject'] },
  'Federated role only': { label: 'Federated role only', effect: 'Allow', principal: 'restricted', actions: ['s3:GetObject'] },
};
export const S3_POLICY_OPTIONS = Object.keys(S3_POLICY_PRESETS);

export const S3_PROJECT_REGION = 'Project region';
export const S3_VERSIONING_OPTIONS = ['Disabled', 'Enabled', 'Suspended'];

export const S3_LIFECYCLE_CLASSES = [
  'Standard-IA',
  'One Zone-IA',
  'Intelligent-Tiering',
  'Glacier Instant Retrieval',
  'Glacier Flexible Retrieval',
  'Glacier Deep Archive',
];

export interface LifecycleRule { id: string; storageClass: string; days: number }

export function lifecycleRulesOf(value: unknown): LifecycleRule[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
    .map((r, i) => ({ id: String(r.id ?? `lc-${i + 1}`), storageClass: String(r.storageClass ?? 'Standard-IA'), days: Number(r.days) || 0 }));
}
