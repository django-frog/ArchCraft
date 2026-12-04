import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import { cfg, norm } from './vpcGraph';

/**
 * Deterministic, pure evaluator for SAA-C03 Challenge 05 (zero-trust edge and federation).
 * Reads node metadata and edges only; no coordinates, time or UI state.
 */

export interface Challenge05Context {
  nodes: AppNode[];
  edges: AppEdge[];
}

const SPA_ID = 'web-mobile-spa';
const BUCKET_ID = 'private-media-bucket';
const API_ID = 'backend-api-ec2';
const DB_ID = 'users-rds-db';

const COMPUTE_TYPES = new Set(['ec2', 'asg', 'lambda', 'worker', 'api']);
const OVER_PRIVILEGED = new Set(['administratoraccess', 'poweruseraccess']);

const byType = (nodes: AppNode[], type: string) => nodes.filter((n) => n.data.serviceType === type);
const byId = (nodes: AppNode[], id: string) => nodes.find((n) => n.id === id);
const isOverPrivileged = (node: AppNode) => OVER_PRIVILEGED.has(norm(cfg(node).policy));

/** Nodes joined to `node` by an edge in either direction (edges here are relationships, not packet flow). */
function neighbours(node: AppNode, { nodes, edges }: Challenge05Context): AppNode[] {
  const ids = new Set<string>();
  for (const edge of edges) {
    if (edge.source === node.id) ids.add(edge.target);
    if (edge.target === node.id) ids.add(edge.source);
  }
  return nodes.filter((n) => ids.has(n.id));
}
const linked = (a: AppNode | undefined, b: AppNode | undefined, ctx: Challenge05Context) =>
  !!a && !!b && neighbours(a, ctx).some((n) => n.id === b.id);

function result(id: string, label: string, findings: Array<[boolean, string]>): ChallengeCheck {
  return { id, label, passed: findings.every(([ok]) => ok), detail: findings.map(([ok, text]) => `${ok ? '✅' : '❌'} ${text}`).join(' ') };
}

const missing = (id: string, label: string, nodeId: string) =>
  result(id, label, [[false, `Required node "${nodeId}" is missing from the canvas. Use Reset Challenge to restore it.`]]);

// ------------------------------------------------------------ 1. no static users

export function checkNoStaticIamUsers(ctx: Challenge05Context): ChallengeCheck {
  const label = 'Static IAM user keys removed from the frontend and compute tiers.';
  const keyed = byType(ctx.nodes, 'iam-user').filter((u) => cfg(u).hasStaticAccessKeys === true);
  const findings: Array<[boolean, string]> = [];
  for (const user of keyed) {
    for (const peer of neighbours(user, ctx)) {
      if (peer.data.serviceType === 'client' || COMPUTE_TYPES.has(peer.data.serviceType)) {
        findings.push([false, `IAM user "${user.data.label}" still has static access keys wired to "${peer.data.label}". Delete the user (or its keys) and use roles instead.`]);
      }
    }
  }
  if (findings.length === 0) {
    findings.push([true, keyed.length ? 'Remaining static-key IAM users are not connected to the frontend or compute tiers.' : 'No IAM user with static access keys remains in the application flow.']);
  }
  return result('no-static-iam-users', label, findings);
}

// ----------------------------------------------- 2. federation and IAM roles

export function checkCognitoFederationAndIamRoles(ctx: Challenge05Context): ChallengeCheck {
  const label = 'Cognito Identity Pool + least-privilege IAM roles (AssumeRoleWithWebIdentity and EC2 instance profile), zero AdministratorAccess.';
  const spa = byId(ctx.nodes, SPA_ID);
  const api = byId(ctx.nodes, API_ID);
  if (!spa) return missing('cognito-federation-iam', label, SPA_ID);
  if (!api) return missing('cognito-federation-iam', label, API_ID);

  const findings: Array<[boolean, string]> = [];

  // The identity pool must be reachable from the SPA, directly or through a User Pool.
  const spaPeers = neighbours(spa, ctx);
  const pools = byType(ctx.nodes, 'cognito-identity-pool').filter((pool) => {
    if (spaPeers.some((p) => p.id === pool.id)) return true;
    return neighbours(pool, ctx).some(
      (p) => p.data.serviceType === 'cognito-user-pool' && spaPeers.some((s) => s.id === p.id)
    );
  });
  if (pools.length === 0) {
    findings.push([false, 'No Cognito Identity Pool is connected to web-mobile-spa (directly or through a Cognito User Pool).']);
  } else {
    const best = pools
      .map((pool) => ({
        pool,
        roles: neighbours(pool, ctx).filter(
          (n) => n.data.serviceType === 'iam-role' && norm(cfg(n).roleType).startsWith('web identity') && !isOverPrivileged(n)
        ),
      }))
      .sort((a, b) => b.roles.length - a.roles.length)[0];
    findings.push([true, `Identity pool "${best.pool.data.label}" is connected to web-mobile-spa.`]);
    findings.push([
      best.roles.length > 0,
      best.roles.length > 0
        ? `Federated role "${best.roles[0].data.label}" (Web Identity, ${cfg(best.roles[0]).policy}) is attached to the pool.`
        : 'Connect the identity pool to an IAM role with Role Type "Web Identity (Cognito)" and a scoped policy (not AdministratorAccess / PowerUserAccess).',
    ]);
    const open = cfg(best.pool).allowUnauthenticated === true;
    findings.push([!open, open ? 'The identity pool allows unauthenticated identities; require sign-in first.' : 'The identity pool only issues credentials to authenticated users.']);
  }

  // Backend: instance profile role, never keys.
  const instanceRoles = neighbours(api, ctx).filter(
    (n) => n.data.serviceType === 'iam-role' && norm(cfg(n).roleType).startsWith('ec2') && !isOverPrivileged(n)
  );
  const flag = cfg(api).iamRoleAttached === true;
  findings.push([
    instanceRoles.length > 0 && flag,
    instanceRoles.length > 0 && flag
      ? `backend-api-ec2 uses instance-profile role "${instanceRoles[0].data.label}".`
      : instanceRoles.length === 0
        ? 'Connect an IAM Role (Role Type "EC2 Instance Profile", scoped policy) to backend-api-ec2.'
        : 'Tick "IAM instance profile attached" on backend-api-ec2.',
  ]);

  // Nothing in the federation path may be an admin.
  const admins = [...byType(ctx.nodes, 'iam-role')].filter((r) => isOverPrivileged(r) && neighbours(r, ctx).length > 0);
  if (admins.length) findings.push([false, `Role(s) with over-broad permissions are still in use: ${admins.map((r) => r.data.label).join(', ')}.`]);
  return result('cognito-federation-iam', label, findings);
}

// ------------------------------------------------------- 3. CloudFront + WAF

const httpsEnforced = (cf: AppNode) =>
  cfg(cf).httpsOnly === true || ['redirect-to-https', 'https-only'].includes(norm(cfg(cf).viewerProtocolPolicy));

const hasWafRules = (waf: AppNode) => Number(cfg(waf).managedRuleGroups) > 0 || cfg(waf).rateBasedRule === true;

const wafFor = (cf: AppNode, ctx: Challenge05Context) =>
  neighbours(cf, ctx).filter((n) => n.data.serviceType === 'waf' && hasWafRules(n));

export function checkCloudFrontOacAndWaf(ctx: Challenge05Context): ChallengeCheck {
  const label = 'CloudFront with OAC + HTTPS enforcement fronts the bucket, with an AWS WAF Web ACL attached; the API is not exposed directly.';
  const bucket = byId(ctx.nodes, BUCKET_ID);
  const api = byId(ctx.nodes, API_ID);
  if (!bucket) return missing('cloudfront-oac-waf', label, BUCKET_ID);
  if (!api) return missing('cloudfront-oac-waf', label, API_ID);

  const distributions = neighbours(bucket, ctx).filter((n) => n.data.serviceType === 'cloudfront');
  const findings: Array<[boolean, string]> = [];
  if (distributions.length === 0) {
    findings.push([false, 'No CloudFront distribution is connected to private-media-bucket.']);
  } else {
    const score = (cf: AppNode) => Number(cfg(cf).oacEnabled === true) + Number(httpsEnforced(cf)) + Number(wafFor(cf, ctx).length > 0);
    const cf = [...distributions].sort((a, b) => score(b) - score(a))[0];
    findings.push([true, `CloudFront "${cf.data.label}" fronts private-media-bucket.`]);
    const oac = cfg(cf).oacEnabled === true;
    findings.push([oac, oac ? 'Origin Access Control (OAC) is enabled.' : 'Enable Origin Access Control on the distribution so only CloudFront can read the bucket.']);
    const https = httpsEnforced(cf);
    findings.push([https, https ? 'Viewers are forced onto HTTPS.' : 'Set Viewer Protocol Policy to redirect-to-https (or https-only).']);
    const waf = wafFor(cf, ctx);
    findings.push([
      waf.length > 0,
      waf.length > 0
        ? `WAF Web ACL "${waf[0].data.label}" is attached with managed/rate-based rules.`
        : 'Connect an AWS WAF Web ACL that has managed rule groups or a rate-based rule to the distribution.',
    ]);
  }

  // Edge ingress: the API must not be reachable straight from the internet.
  const protectedEdge = neighbours(api, ctx).some(
    (n) => n.data.serviceType === 'cloudfront' && httpsEnforced(n) && wafFor(n, ctx).length > 0
  );
  const exposed = cfg(api).publicIp === true && !protectedEdge;
  findings.push([
    !exposed,
    exposed
      ? 'backend-api-ec2 is still exposed directly (public IP, no HTTPS + WAF CloudFront in front). Connect it to the protected distribution or remove its public IP.'
      : 'backend-api-ec2 is not directly exposed to the internet.',
  ]);
  return result('cloudfront-oac-waf', label, findings);
}

// ---------------------------------------------------------- 4. S3 lockdown

const isPublicPolicy = (policy: unknown) => /\(\*\)|public/i.test(String(policy ?? ''));

export function checkPrivateS3Lockdown(ctx: Challenge05Context): ChallengeCheck {
  const label = 'private-media-bucket has Block Public Access on and no public wildcard policy.';
  const bucket = byId(ctx.nodes, BUCKET_ID);
  if (!bucket) return missing('private-s3-lockdown', label, BUCKET_ID);
  const block = cfg(bucket).publicAccessBlock === true;
  const publicPolicy = isPublicPolicy(cfg(bucket).bucketPolicy);
  return result('private-s3-lockdown', label, [
    [block, block ? 'Block Public Access is enabled.' : 'Enable Block Public Access on the bucket.'],
    [!publicPolicy, publicPolicy ? `Bucket policy "${cfg(bucket).bucketPolicy}" still grants public read; switch it to "CloudFront OAC only".` : `Bucket policy is "${cfg(bucket).bucketPolicy ?? 'None'}" (no public access).`],
  ]);
}

// ------------------------------------------------- 5. Secrets Manager + KMS

export function checkSecretsManagerAndKms(ctx: Challenge05Context): ChallengeCheck {
  const label = 'Secrets Manager replaces hardcoded DB credentials, and a KMS key encrypts S3 and RDS at rest.';
  const bucket = byId(ctx.nodes, BUCKET_ID);
  const api = byId(ctx.nodes, API_ID);
  const db = byId(ctx.nodes, DB_ID);
  if (!bucket) return missing('secrets-kms', label, BUCKET_ID);
  if (!api) return missing('secrets-kms', label, API_ID);
  if (!db) return missing('secrets-kms', label, DB_ID);

  const findings: Array<[boolean, string]> = [];

  const secrets = byType(ctx.nodes, 'secrets-manager').filter((s) => linked(s, api, ctx) && linked(s, db, ctx));
  if (secrets.length === 0) {
    findings.push([false, 'No Secrets Manager secret is connected to both backend-api-ec2 and users-rds-db.']);
  } else {
    findings.push([true, `Secret "${secrets[0].data.label}" is connected to the API and the database.`]);
    const rotating = secrets.some((s) => cfg(s).autoRotation === true);
    findings.push([rotating, rotating ? 'Automatic rotation is enabled.' : 'Enable automatic rotation on the secret.']);
  }
  const hardcoded = cfg(api).hardcodedDbPassword === true;
  findings.push([!hardcoded, hardcoded ? 'backend-api-ec2 still has the DB password hardcoded in its config; clear that flag.' : 'No hardcoded DB password on backend-api-ec2.']);

  const keys = byType(ctx.nodes, 'kms').filter(
    (k) => norm(cfg(k).keyType).startsWith('customer') && linked(k, bucket, ctx) && linked(k, db, ctx)
  );
  if (keys.length === 0) {
    findings.push([false, 'No customer managed KMS key is connected to both private-media-bucket and users-rds-db.']);
  } else {
    findings.push([true, `KMS key "${keys[0].data.label}" is connected to the bucket and the database.`]);
  }
  const s3Encrypted = cfg(bucket).encryption === 'SSE-KMS';
  findings.push([s3Encrypted, s3Encrypted ? 'Bucket encryption is SSE-KMS.' : 'Set the bucket Encryption to SSE-KMS.']);
  const rdsEncrypted = cfg(db).encryptedAtRest === true;
  findings.push([rdsEncrypted, rdsEncrypted ? 'RDS is encrypted at rest.' : 'Tick "Encrypted at rest" on users-rds-db.']);
  return result('secrets-kms', label, findings);
}

export const CHALLENGE_05_CHECKS = [
  checkNoStaticIamUsers,
  checkCognitoFederationAndIamRoles,
  checkCloudFrontOacAndWaf,
  checkPrivateS3Lockdown,
  checkSecretsManagerAndKms,
] as const;

export function evaluateChallenge05(nodes: AppNode[], edges: AppEdge[]): ChallengeEvaluation {
  const checks = CHALLENGE_05_CHECKS.map((check) => check({ nodes, edges }));
  const passedCount = checks.filter((c) => c.passed).length;
  return { passed: passedCount === checks.length, score: Math.round((passedCount / checks.length) * 100), checks };
}

/** Counts of security anti-patterns, for the before/after comparison. */
export function summarizeSecurityPosture(nodes: AppNode[], edges: AppEdge[]) {
  const ctx = { nodes, edges };
  const spa = byId(nodes, SPA_ID);
  const api = byId(nodes, API_ID);
  const bucket = byId(nodes, BUCKET_ID);
  const db = byId(nodes, DB_ID);
  const protectedEdge =
    !!api && neighbours(api, ctx).some((n) => n.data.serviceType === 'cloudfront' && httpsEnforced(n) && wafFor(n, ctx).length > 0);
  return {
    staticKeyUsers: byType(nodes, 'iam-user').filter((u) => cfg(u).hasStaticAccessKeys === true).length,
    adminPrincipals: [...byType(nodes, 'iam-user'), ...byType(nodes, 'iam-role')].filter(isOverPrivileged).length,
    publicBuckets: byType(nodes, 's3').filter((b) => cfg(b).publicAccessBlock !== true || isPublicPolicy(cfg(b).bucketPolicy)).length,
    unencryptedStores: Number(!!bucket && cfg(bucket).encryption !== 'SSE-KMS') + Number(!!db && cfg(db).encryptedAtRest !== true),
    hardcodedSecrets: Number(!!api && cfg(api).hardcodedDbPassword === true),
    exposedOrigins: Number(!!api && cfg(api).publicIp === true && !protectedEdge),
    federated: !!spa && byType(nodes, 'cognito-identity-pool').some((p) => linked(p, spa, ctx) || neighbours(p, ctx).some((n) => linked(n, spa, ctx))),
  };
}
