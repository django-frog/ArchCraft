import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import { BACKUP_BUCKET_ID, BACKUP_EC2_ID, BACKUP_ROLE_POLICY, DEV_USERS, OPS_USERS } from '../data/challenge14';
import { cfg, norm } from './vpcGraph';
import { GraphModel, checkResult } from './graphModel';

/** Deterministic evaluator for Daily Challenge 6 (root MFA, IAM groups, roles instead of access keys). */

const S3_POLICIES = ['amazons3fullaccess', 'custom: s3 read/write on app buckets', 'amazons3readonlyaccess'];
const EC2_POLICIES = ['amazonec2fullaccess', 'custom: ec2 start/stop/describe', 'amazonec2readonlyaccess'];
const isAdmin = (p: unknown) => norm(p) === 'administratoraccess' || norm(p) === 'poweruseraccess';
const groupNamed = (m: GraphModel, name: string) => m.ofType('iam-group').find((g) => norm(g.data.label) === name);

export function checkRootHardened(m: GraphModel): ChallengeCheck {
  const root = m.ofType('iam-root')[0];
  const c = cfg(root);
  return checkResult('root-hardened', 'Root account: MFA enabled and not used for regular operations.', [
    [!!root, root ? 'Root account node is on the canvas.' : 'Keep the AWS Root Account node on the canvas.'],
    [c.mfaEnabled === true, c.mfaEnabled === true ? 'MFA is enabled on the root user.' : 'Root has no MFA. A stolen root password would give unrestricted, un-revocable control of the account: enable MFA (mfaEnabled: true).'],
    [c.usedForDailyAdmin === false, c.usedForDailyAdmin === false ? 'Root is reserved for break-glass tasks.' : 'Root is still used for daily administration. Root cannot be limited by IAM policies: do daily work with IAM users or roles and keep root for the few tasks that need it.'],
    [c.hasAccessKeys !== true, c.hasAccessKeys !== true ? 'No root access keys exist.' : 'Root has access keys. Delete them.'],
  ]);
}

export function checkGroups(m: GraphModel): ChallengeCheck {
  const dev = groupNamed(m, 'developers');
  const ops = groupNamed(m, 'operations');
  const devPolicy = norm(cfg(dev).policy);
  const opsPolicy = norm(cfg(ops).policy);
  const member = (u: string, g?: AppNode) => !!g && cfg(m.get(u)).groupId === g.id;
  const findings: Array<[boolean, string]> = [
    [!!dev, dev ? 'Developers group exists.' : 'Create an IAM Group named Developers.'],
    [!!ops, ops ? 'Operations group exists.' : 'Create an IAM Group named Operations.'],
    [!dev || S3_POLICIES.includes(devPolicy), !dev ? 'Developers needs an S3 policy once created.' : S3_POLICIES.includes(devPolicy) ? `Developers carries a scoped S3 policy (${cfg(dev).policy}).` : isAdmin(devPolicy) ? 'Developers has an administrator-level policy: developers only need S3 read/write, so grant least privilege.' : 'Attach an S3 policy to Developers (for example "Custom: S3 read/write on app buckets").'],
    [!ops || EC2_POLICIES.includes(opsPolicy), !ops ? 'Operations needs an EC2 policy once created.' : EC2_POLICIES.includes(opsPolicy) ? `Operations carries a scoped EC2 policy (${cfg(ops).policy}).` : isAdmin(opsPolicy) ? 'Operations has an administrator-level policy: operations engineers only need EC2 management.' : 'Attach an EC2 policy to Operations.'],
  ];
  for (const u of DEV_USERS) findings.push([member(u, dev), member(u, dev) ? `${u} is a member of Developers.` : `Add ${u} to the Developers group.`]);
  for (const u of OPS_USERS) findings.push([member(u, ops), member(u, ops) ? `${u} is a member of Operations.` : `Add ${u} to the Operations group.`]);
  return checkResult('iam-groups', 'IAM Groups Developers (S3) and Operations (EC2) exist, with all four users assigned.', findings);
}

export function checkNoDirectPolicies(m: GraphModel): ChallengeCheck {
  const findings: Array<[boolean, string]> = [...DEV_USERS, ...OPS_USERS].map((u) => {
    const p = cfg(m.get(u)).policy;
    const none = !m.get(u) || norm(p) === 'none' || norm(p) === '';
    return [none, none ? `${u} has no policy attached directly.` : `${u} still has "${p}" attached directly. Attach permissions to the group and set the user's policy to None so access is managed in one place.`];
  });
  return checkResult('no-direct-user-policies', 'Permissions flow through groups: no policies attached directly to users.', findings);
}

export function checkBackupRole(m: GraphModel): ChallengeCheck {
  const ec2 = m.get(BACKUP_EC2_ID);
  const s3 = m.get(BACKUP_BUCKET_ID);
  const keyEdge = m.edges.some((e) => e.data?.credential === 'AccessKey' && ((e.source === BACKUP_EC2_ID && e.target === BACKUP_BUCKET_ID) || (e.source === BACKUP_BUCKET_ID && e.target === BACKUP_EC2_ID)));
  const keyUsers = m.ofType('iam-user').filter((u) => cfg(u).hasStaticAccessKeys === true && m.linked(u.id, BACKUP_EC2_ID));
  const roles = m.neighbours(BACKUP_EC2_ID, 'iam-role');
  const ec2Role = roles.find((r) => norm(cfg(r).roleType).startsWith('ec2'));
  const policy = String(cfg(ec2Role).policy ?? '');
  const scoped = policy === BACKUP_ROLE_POLICY;
  return checkResult('backup-role', 'backup-worker uses an IAM Role (EC2 trust) scoped to s3:PutObject on prod-db-backups/*, with no static key.', [
    [!!ec2 && !!s3, ec2 && s3 ? 'backup-worker and prod-db-backups are on the canvas.' : 'Keep backup-worker and prod-db-backups on the canvas.'],
    [!keyEdge && keyUsers.length === 0, keyEdge || keyUsers.length ? 'A static AccessKey is still configured for backup-worker. Long-lived keys on disk leak and need manual rotation: remove it.' : 'The static AccessKey has been removed.'],
    [!!ec2Role, ec2Role ? `Role "${ec2Role.data.label}" is connected with an EC2 trust policy.` : 'Attach an IAM Role with role type "EC2 Instance Profile" (trust policy for ec2.amazonaws.com) to backup-worker.'],
    [cfg(ec2).iamRoleAttached === true, cfg(ec2).iamRoleAttached === true ? 'The instance profile is attached to the instance.' : 'Tick "IAM instance profile attached" on backup-worker so the role is actually assumed.'],
    [!ec2Role || scoped, !ec2Role ? 'The role needs a scoped policy once created.' : scoped ? 'Permission is limited to s3:PutObject on arn:aws:s3:::prod-db-backups/*.' : isAdmin(policy) || norm(policy).includes('readonly') || norm(policy).includes('read/write') ? `Policy "${policy}" is broader than the job needs. Backups only need s3:PutObject on arn:aws:s3:::prod-db-backups/*.` : `Choose "${BACKUP_ROLE_POLICY}".`],
    [!keyEdge && !!ec2Role && m.edges.some((e) => e.source === BACKUP_EC2_ID && e.target === BACKUP_BUCKET_ID && e.data?.credential !== 'AccessKey') || (!keyEdge && !!ec2Role && m.linked(ec2Role.id, BACKUP_BUCKET_ID)), 'The write path to the bucket exists and no longer uses an AccessKey (keep the EC2 → S3 edge, with credential IAM Role, or link the role to the bucket).'],
  ]);
}

export function evaluateChallenge14(nodes: AppNode[], edges: AppEdge[]): ChallengeEvaluation {
  const m = new GraphModel(nodes, edges);
  const checks = [checkRootHardened(m), checkGroups(m), checkNoDirectPolicies(m), checkBackupRole(m)];
  const n = checks.filter((c) => c.passed).length;
  return { passed: n === checks.length, score: Math.round((n / checks.length) * 100), checks };
}

export function summarizeIam(nodes: AppNode[], edges: AppEdge[]) {
  const m = new GraphModel(nodes, edges);
  const root = cfg(m.ofType('iam-root')[0]);
  const direct = [...DEV_USERS, ...OPS_USERS].filter((u) => { const p = norm(cfg(m.get(u)).policy); return p && p !== 'none'; }).length;
  const grouped = [...DEV_USERS, ...OPS_USERS].filter((u) => !!cfg(m.get(u)).groupId).length;
  const keyEdge = m.edges.some((e) => e.data?.credential === 'AccessKey');
  return {
    root: `${root.mfaEnabled ? 'MFA on' : 'No MFA'} · ${root.usedForDailyAdmin ? 'daily admin' : 'break-glass only'}`,
    users: `${direct} with direct policies · ${grouped} in groups`,
    backup: keyEdge ? 'Static AccessKey on disk' : m.neighbours(BACKUP_EC2_ID, 'iam-role').length ? 'IAM role (temporary credentials)' : 'No credential',
  };
}
