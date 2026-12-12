import type { AppNode } from '../store/useArchStore';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import { DR_REGION, LOGS_BUCKET_ID, MEDIA_BUCKET_ID, SOURCE_REGION } from '../data/challenge13';
import { S3_POLICY_PRESETS, S3_PROJECT_REGION, lifecycleRulesOf } from '../data/s3Config';
import { cfg } from './vpcGraph';

/** Deterministic evaluator for Daily Challenge 5 (S3 hosting, replication and lifecycle). */

function result(id: string, label: string, findings: Array<[boolean, string]>): ChallengeCheck {
  return { id, label, passed: findings.every(([ok]) => ok), detail: findings.map(([ok, t]) => `${ok ? '✅' : '❌'} ${t}`).join(' ') };
}

const find = (nodes: AppNode[], id: string) => nodes.find((n) => n.id === id);
const regionOf = (n: AppNode | undefined, projectRegion: string) => {
  const r = String(cfg(n).bucketRegion || S3_PROJECT_REGION);
  return r === S3_PROJECT_REGION ? projectRegion : r;
};
const policyOf = (n: AppNode | undefined) => S3_POLICY_PRESETS[String(cfg(n).bucketPolicy ?? 'None')] ?? null;
const isPublicPrincipal = (n: AppNode | undefined) => policyOf(n)?.principal === '*';

export function checkPublicStaticHosting(nodes: AppNode[], region: string): ChallengeCheck {
  const label = 'media-public-assets: static hosting on, public read-only policy (Allow * s3:GetObject), no public writes.';
  const b = find(nodes, MEDIA_BUCKET_ID);
  const policy = policyOf(b);
  const publicPolicy = isPublicPrincipal(b);
  const extra = policy?.actions.filter((a) => a !== 's3:GetObject') ?? [];
  const ok = publicPolicy && extra.length === 0 && !!policy?.actions.includes('s3:GetObject');
  return result('public-static-hosting', label, [
    [!!b, b ? 'Bucket exists.' : 'Keep media-public-assets on the canvas.'],
    [regionOf(b, region) === SOURCE_REGION, `Bucket region is ${regionOf(b, region)}${regionOf(b, region) === SOURCE_REGION ? '.' : `; it must stay in ${SOURCE_REGION}.`}`],
    [cfg(b).staticWebsiteHosting === true, cfg(b).staticWebsiteHosting === true ? 'Static website hosting is enabled.' : 'Enable static website hosting so the bucket serves a website endpoint.'],
    [cfg(b).publicAccessBlock === false, cfg(b).publicAccessBlock === false ? 'Block Public Access is off on this bucket, so a public policy can take effect.' : 'Block Public Access is still on, so even a public policy is ignored and visitors get 403. Turn it off for this one bucket.'],
    [publicPolicy && !!policy?.actions.includes('s3:GetObject'), publicPolicy ? 'Policy allows Principal * to read objects.' : 'No policy grants Allow, Principal *, s3:GetObject. Choose the "PublicReadGetObject (*)" policy.'],
    [extra.length === 0 || !publicPolicy, extra.length && publicPolicy ? `The policy also allows ${extra.join(', ')} to everyone on the internet: anyone could ${extra.includes('s3:*') ? 'upload, overwrite and delete' : 'upload and overwrite'} your assets. Grant only s3:GetObject (least privilege).` : 'The policy grants no write or delete actions.'],
    [ok, ok ? 'Public read-only access is correctly scoped.' : 'The bucket does not yet serve public read-only content.'],
  ]);
}

export function checkPrivateAuditBucket(nodes: AppNode[], region: string): ChallengeCheck {
  const label = 'compliance-audit-logs: Block Public Access fully enabled and no public bucket policy.';
  const b = find(nodes, LOGS_BUCKET_ID);
  const publicPolicy = isPublicPrincipal(b);
  return result('private-audit-bucket', label, [
    [!!b, b ? 'Bucket exists.' : 'Keep compliance-audit-logs on the canvas.'],
    [regionOf(b, region) === SOURCE_REGION, `Bucket region is ${regionOf(b, region)}${regionOf(b, region) === SOURCE_REGION ? '.' : `; it must be ${SOURCE_REGION}.`}`],
    [cfg(b).publicAccessBlock === true, cfg(b).publicAccessBlock === true ? 'Block Public Access is enabled.' : 'Block Public Access is off. Audit logs must never be publicly reachable: enable it (BlockPublicAccess: true).'],
    [!publicPolicy, publicPolicy ? 'The bucket policy grants access to everyone (Principal *).' : 'No public bucket policy.'],
  ]);
}

export function checkVersioningAndReplication(nodes: AppNode[], region: string): ChallengeCheck {
  const label = 'Versioning is enabled on source and destination, and Cross-Region Replication links eu-west-1 to eu-central-1.';
  const src = find(nodes, LOGS_BUCKET_ID);
  const destId = String(cfg(src).replicationDestinationId || '');
  const dest = destId ? find(nodes, destId) : undefined;
  const v = (n: AppNode | undefined) => String(cfg(n).versioning ?? 'Disabled');
  const destRegion = regionOf(dest, region);
  const destPrivate = cfg(dest).publicAccessBlock === true && !isPublicPrincipal(dest);
  return result('versioning-and-crr', label, [
    [v(src) === 'Enabled', v(src) === 'Enabled' ? 'Source versioning is Enabled, which also protects against accidental deletes.' : `Source versioning is ${v(src)}. Enable it: replication requires it and it protects objects from accidental deletion.`],
    [!!dest, dest ? `Replication rule targets ${dest.data.label}.` : 'No replication rule: pick a destination under "Replicate to" on the logs bucket.'],
    [!dest || dest.id !== src?.id, 'Destination is a different bucket than the source.'],
    [!dest || destRegion === DR_REGION, dest ? (destRegion === DR_REGION ? `Destination is in ${DR_REGION}.` : `Destination is in ${destRegion}. Cross-Region Replication must target ${DR_REGION}.`) : 'The destination must be in eu-central-1.'],
    [!dest || destRegion !== regionOf(src, region), 'Source and destination are in different Regions.'],
    [!!dest && v(dest) === 'Enabled', dest ? (v(dest) === 'Enabled' ? 'Destination versioning is Enabled.' : `Destination versioning is ${v(dest)}. Replication needs versioning on both buckets.`) : 'Destination needs versioning once it is chosen.'],
    [!dest || destPrivate, !dest || destPrivate ? 'The replica is private too.' : 'The replica holds audit logs, so it must also block public access.'],
  ]);
}

export function checkLifecycleTiering(nodes: AppNode[]): ChallengeCheck {
  const label = 'Lifecycle: Standard → Standard-IA at 30 days → Glacier Deep Archive at 90+ days.';
  const rules = lifecycleRulesOf(cfg(find(nodes, LOGS_BUCKET_ID)).lifecycleRules);
  const ia = rules.filter((r) => r.storageClass === 'Standard-IA').sort((a, b) => a.days - b.days)[0];
  const da = rules.filter((r) => r.storageClass === 'Glacier Deep Archive').sort((a, b) => a.days - b.days)[0];
  return result('lifecycle-tiering', label, [
    [!!ia, ia ? `Transition to Standard-IA after ${ia.days} days.` : 'Add a transition to Standard-IA.'],
    [!ia || ia.days >= 30, !ia || ia.days >= 30 ? 'Standard-IA timing respects the 30-day minimum.' : `Standard-IA after ${ia.days} days is invalid: S3 requires objects to stay in Standard at least 30 days.`],
    [!!da, da ? `Transition to Glacier Deep Archive after ${da.days} days.` : 'Add a transition to Glacier Deep Archive for long-term retention.'],
    [!da || da.days >= 90, !da || da.days >= 90 ? 'Deep Archive timing is 90 days or later.' : `Deep Archive after ${da.days} days is too early; archive at 90 days or more, after the data has aged through Standard-IA.`],
    [!ia || !da || da.days > ia.days, !ia || !da || da.days > ia.days ? 'Tiers step down in order: Standard, then Standard-IA, then Deep Archive.' : 'Deep Archive must come after Standard-IA, not before or at the same time.'],
  ]);
}

export function evaluateChallenge13(nodes: AppNode[], region: string): ChallengeEvaluation {
  const checks = [checkPublicStaticHosting(nodes, region), checkPrivateAuditBucket(nodes, region), checkVersioningAndReplication(nodes, region), checkLifecycleTiering(nodes)];
  const n = checks.filter((c) => c.passed).length;
  return { passed: n === checks.length, score: Math.round((n / checks.length) * 100), checks };
}

export function summarizeS3(nodes: AppNode[], region: string) {
  const media = find(nodes, MEDIA_BUCKET_ID);
  const logs = find(nodes, LOGS_BUCKET_ID);
  const dest = find(nodes, String(cfg(logs).replicationDestinationId || ''));
  const rules = lifecycleRulesOf(cfg(logs).lifecycleRules).sort((a, b) => a.days - b.days);
  const policy = policyOf(media);
  return {
    mediaAccess: !isPublicPrincipal(media) ? 'Not public' : `Public: ${policy?.actions.join(', ')}`,
    logsBlock: cfg(logs).publicAccessBlock === true ? 'Block Public Access on' : 'Public access possible',
    versioning: `${String(cfg(logs).versioning ?? 'Disabled')} / ${String(cfg(dest).versioning ?? 'n/a')}`,
    replication: dest ? `${regionOf(logs, region)} → ${regionOf(dest, region)}` : 'None',
    lifecycle: rules.length ? rules.map((r) => `${r.storageClass} @${r.days}d`).join(', ') : 'Standard forever',
  };
}
