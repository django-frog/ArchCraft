import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import { ALB_17, EBS_17, EC2_17, RDS_17, S3_17 } from '../data/challenge17';
import { cfg, norm } from './vpcGraph';
import { GraphModel, checkResult } from './graphModel';

/** Deterministic evaluator for Daily Challenge 9 (WAF/Shield, Cognito/Secrets, KMS/Macie, threat detection). */

const isCmk = (k: AppNode | undefined) => !!k && norm(cfg(k).keyType).startsWith('customer');
const on = (m: GraphModel, type: string) => m.ofType(type).filter((n) => cfg(n).enabled === true);

export function checkPerimeter(m: GraphModel): ChallengeCheck {
  const waf = m.neighbours(ALB_17, 'waf')[0];
  const shield = m.neighbours(ALB_17, 'shield')[0];
  const c = cfg(waf);
  return checkResult('perimeter', 'AWS WAF on the ALB (managed SQLi rules + custom string-match block) and AWS Shield protection.', [
    [!!waf, waf ? 'A WAF Web ACL is attached to the ALB.' : 'Attach an AWS WAF Web ACL to the ALB (edge WAF → ALB). Without it, SQL injection and other OWASP Layer 7 attacks reach the app.'],
    [!!waf && c.sqliManagedRules === true, waf && c.sqliManagedRules === true ? 'AWS Managed SQL injection rule group is enabled.' : 'Enable the AWS Managed SQLi rule group on the Web ACL.'],
    [!!waf && c.customStringMatchBlock === true, waf && c.customStringMatchBlock === true ? 'A custom string-match rule blocks known-bad patterns.' : 'Add a custom string-match block rule to the Web ACL.'],
    [!!shield, shield ? `AWS Shield (${cfg(shield).tier}) protects the ALB against DDoS${cfg(shield).tier === 'Advanced' ? ' with response-team support and cost protection' : ': Standard is automatic, Advanced adds the DRT and cost protection'}.` : 'Connect AWS Shield to the ALB for DDoS protection.'],
  ]);
}

export function checkIdentityAndSecrets(m: GraphModel): ChallengeCheck {
  const pool = m.ofType('cognito-user-pool').find((p) => m.linked(p.id, ALB_17) || m.neighbours(p.id, 'client').length > 0);
  const secret = m.neighbours(EC2_17, 'secrets-manager')[0] ?? m.neighbours(RDS_17, 'secrets-manager')[0];
  const ec2 = m.get(EC2_17);
  return checkResult('identity-secrets', 'Cognito authenticates end users and Secrets Manager (with rotation) replaces the hardcoded RDS password.', [
    [!!pool, pool ? 'Cognito User Pool is connected for end-user sign-in.' : 'Add an Amazon Cognito User Pool and connect it to the ALB (authenticate action) or the client.'],
    [!!secret, secret ? 'Secrets Manager is connected to the application.' : 'Add AWS Secrets Manager and connect it to the app-server (and the database).'],
    [!!secret && cfg(secret).autoRotation === true, secret && cfg(secret).autoRotation === true ? `The secret rotates automatically every ${cfg(secret).rotationDays ?? 30} days.` : 'Turn on automatic rotation so a leaked password expires by itself.'],
    [cfg(ec2).hardcodedDbPassword !== true, cfg(ec2).hardcodedDbPassword !== true ? 'The hardcoded DB password flag is cleared on the instance.' : 'The instance still has the DB password hardcoded in its config. Fetch it from Secrets Manager at runtime and clear the flag.'],
  ]);
}

export function checkEncryption(m: GraphModel): ChallengeCheck {
  const s3 = m.get(S3_17), rds = m.get(RDS_17), ebs = m.get(EBS_17);
  const key = (n: AppNode | undefined) => m.get(String(cfg(n).kmsKeyId || ''));
  const s3Key = key(s3), rdsKey = key(rds), ebsKey = key(ebs);
  const macie = m.ofType('macie').find((x) => cfg(x).enabled === true && cfg(x).targetBucketId === S3_17);
  const sameKey = !!s3Key && s3Key.id === rdsKey?.id && s3Key.id === ebsKey?.id;
  return checkResult('encryption-pii', 'One customer managed KMS key encrypts S3, EBS and RDS, and Macie scans the PII bucket.', [
    [norm(cfg(s3).encryption) === 'sse-kms' && !!s3Key, norm(cfg(s3).encryption) === 'sse-kms' && s3Key ? `S3 uses SSE-KMS with ${s3Key.data.label}.` : 'Set the S3 bucket to SSE-KMS and choose your KMS key.'],
    [cfg(ebs).encrypted === true && !!ebsKey, cfg(ebs).encrypted === true && ebsKey ? `EBS volume is encrypted with ${ebsKey.data.label}.` : 'Encrypt the EBS volume with your KMS key.'],
    [cfg(rds).encryptedAtRest === true && !!rdsKey, cfg(rds).encryptedAtRest === true && rdsKey ? `RDS is encrypted with ${rdsKey.data.label}.` : 'Encrypt RDS at rest with your KMS key.'],
    [[s3Key, rdsKey, ebsKey].every((k) => !k || isCmk(k)), [s3Key, rdsKey, ebsKey].some((k) => k && !isCmk(k)) ? 'An AWS managed key is in use. Use a Customer managed key (CMK) so you control the key policy, rotation and revocation.' : 'Keys are customer managed (CMK).'],
    [!s3Key || cfg(s3Key).keyRotation === true, !s3Key || cfg(s3Key).keyRotation === true ? 'Automatic key rotation is on.' : 'Enable automatic key rotation on the CMK.'],
    [sameKey || (!!s3Key && !!rdsKey && !!ebsKey), 'S3, EBS and RDS are all covered by a customer managed key.'],
    [!!macie, macie ? 'Macie is enabled on the PII bucket and will flag PII exposure.' : 'Enable Amazon Macie and point it at customer-pii-bucket to discover PII automatically.'],
  ]);
}

export function checkDetection(m: GraphModel): ChallengeCheck {
  const gd = on(m, 'guardduty').length > 0, ins = on(m, 'inspector').length > 0, det = on(m, 'detective').length > 0;
  return checkResult('threat-detection', 'GuardDuty, Inspector and Detective are enabled.', [
    [gd, gd ? 'GuardDuty analyses CloudTrail, VPC Flow Logs and DNS logs for anomalies.' : 'Enable Amazon GuardDuty: log-based threat detection (compromised instances, unusual API calls).'],
    [ins, ins ? 'Inspector scans EC2 for vulnerabilities and unintended network exposure.' : 'Enable Amazon Inspector for EC2 vulnerability and port scanning.'],
    [det, det ? 'Detective builds investigation graphs for root-cause analysis.' : 'Enable Amazon Detective to investigate findings and find root cause.'],
  ]);
}

export function evaluateChallenge17(nodes: AppNode[], edges: AppEdge[]): ChallengeEvaluation {
  const m = new GraphModel(nodes, edges);
  const checks = [checkPerimeter(m), checkIdentityAndSecrets(m), checkEncryption(m), checkDetection(m)];
  const n = checks.filter((c) => c.passed).length;
  return { passed: n === checks.length, score: Math.round((n / checks.length) * 100), checks };
}

export function summarizeSecurity(nodes: AppNode[], edges: AppEdge[]) {
  const m = new GraphModel(nodes, edges);
  const yn = (v: boolean) => (v ? 'Yes' : 'No');
  return {
    waf: yn(m.neighbours(ALB_17, 'waf').length > 0),
    secrets: cfg(m.get(EC2_17)).hardcodedDbPassword === true ? 'Hardcoded password' : 'Secrets Manager',
    encryption: `${[S3_17, EBS_17, RDS_17].filter((id) => !!m.get(String(cfg(m.get(id)).kmsKeyId || ''))).length}/3 under a CMK`,
    detection: [on(m, 'guardduty').length && 'GuardDuty', on(m, 'inspector').length && 'Inspector', on(m, 'detective').length && 'Detective', on(m, 'macie').length && 'Macie'].filter(Boolean).join(', ') || 'None',
  };
}
