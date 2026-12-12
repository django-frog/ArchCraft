import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import { cfg, indexNodes, nearestSubnet, strList, subnetAzs } from './vpcGraph';

/** Deterministic evaluator for Daily Challenge 4 (EBS vs EFS vs Instance Store, and the cross-AZ snapshot workflow). */

const WEBS = ['web-1', 'web-2'];
const DB = 'db-server';
const LEGACY = 'legacy-data-vol';

function result(id: string, label: string, findings: Array<[boolean, string]>): ChallengeCheck {
  return { id, label, passed: findings.every(([ok]) => ok), detail: findings.map(([ok, t]) => `${ok ? '✅' : '❌'} ${t}`).join(' ') };
}

class Model {
  nodes: AppNode[];
  edges: AppEdge[];
  byId: Map<string, AppNode>;
  constructor(nodes: AppNode[], edges: AppEdge[]) {
    this.nodes = nodes;
    this.edges = edges;
    this.byId = indexNodes(nodes);
  }
  /** The single AZ a node sits in, from its subnet; null if it is not placed in a one-AZ subnet. */
  az(node: AppNode | undefined): string | null {
    if (!node) return null;
    const subnet = nearestSubnet(node, this.byId);
    const azs = subnet ? subnetAzs(subnet) : [];
    return azs.length === 1 ? azs[0] : null;
  }
  neighbours(id: string, type?: string): AppNode[] {
    return this.edges
      .filter((e) => e.source === id || e.target === id)
      .map((e) => this.byId.get(e.source === id ? e.target : e.source))
      .filter((n): n is AppNode => !!n && (!type || n.data.serviceType === type));
  }
  linked(a: string, b: string) { return this.edges.some((e) => (e.source === a && e.target === b) || (e.source === b && e.target === a)); }
  ofType(type: string) { return this.nodes.filter((n) => n.data.serviceType === type); }
}

const isPersistentVolume = (n: AppNode) => ['gp3', 'io2'].includes(String(cfg(n).volumeType));

/** EBS volumes (and instance stores) linked to instances in more than one AZ. */
function crossAzAttachments(m: Model): string[] {
  const bad: string[] = [];
  for (const vol of m.ofType('ebs')) {
    const servers = m.neighbours(vol.id).filter((n) => ['ec2', 'asg'].includes(n.data.serviceType));
    const volAz = m.az(vol);
    const wrong = servers.filter((s) => volAz && m.az(s) && m.az(s) !== volAz);
    if (new Set(servers.map((s) => m.az(s))).size > 1) bad.push(`${vol.id} is linked to instances in different AZs`);
    else if (wrong.length) bad.push(`${vol.id} (${volAz}) is linked to ${wrong.map((s) => `${s.id} (${m.az(s)})`).join(', ')}`);
  }
  return bad;
}

export function checkSharedEfs(m: Model): ChallengeCheck {
  const label = 'Shared uploads use Amazon EFS with mount targets in us-east-1a and us-east-1b, linked to both web servers.';
  const webs = WEBS.map((id) => m.byId.get(id));
  const efsList = m.ofType('efs');
  const efsAzs = (efs: AppNode) => {
    const subnets = [nearestSubnet(efs, m.byId), ...strList(cfg(efs).subnetIds).map((id) => m.byId.get(id))];
    return [...new Set(subnets.flatMap((s) => (s ? subnetAzs(s) : [])))].sort();
  };
  const shared = efsList.find((e) => WEBS.every((w) => m.linked(w, e.id)));
  const storeOnWeb = m.ofType('instance-store').filter((s) => WEBS.some((w) => m.linked(w, s.id)));
  const ebsShared = m.ofType('ebs').filter((v) => WEBS.every((w) => m.linked(w, v.id)));
  const azs = shared ? efsAzs(shared) : [];
  return result('shared-efs', label, [
    [webs.every(Boolean), webs.every(Boolean) ? 'Both web servers exist.' : 'web-1 and web-2 must stay on the canvas.'],
    [storeOnWeb.length === 0, storeOnWeb.length ? `Ephemeral Instance Store ${storeOnWeb.map((s) => s.id).join(', ')} still holds web data. It is lost when the instance stops and cannot be shared. Remove it.` : 'No Instance Store holds the web uploads.'],
    [ebsShared.length === 0, ebsShared.length ? `${ebsShared.map((v) => v.id).join(', ')} is linked to servers in two AZs. An EBS volume lives in one AZ and attaches to one instance at a time, so it cannot be shared this way. Use EFS.` : 'No single EBS volume is stretched across both AZs.'],
    [!!shared, shared ? `${shared.id} is linked to web-1 and web-2.` : 'Add an EFS file system and link it to both web servers.'],
    [azs.includes('us-east-1a') && azs.includes('us-east-1b'), shared ? (azs.includes('us-east-1a') && azs.includes('us-east-1b') ? 'EFS has mount targets in us-east-1a and us-east-1b.' : `EFS only has mount targets in ${azs.join(', ') || 'no AZ'}. Add the other subnet under "Also has mount targets in" so instances in that AZ can mount it.`) : 'EFS needs a mount target in each AZ.'],
  ]);
}

export function checkDatabaseVolume(m: Model): ChallengeCheck {
  const label = 'db-server has a persistent EBS volume (gp3 or io2) in its own AZ with Delete on termination turned off.';
  const db = m.byId.get(DB);
  const volumes = m.neighbours(DB, 'ebs');
  const dbAz = m.az(db);
  const good = volumes.filter((v) => isPersistentVolume(v) && cfg(v).deleteOnTermination === false && m.az(v) === dbAz);
  const wrongType = volumes.filter((v) => !isPersistentVolume(v));
  const deletes = volumes.filter((v) => isPersistentVolume(v) && cfg(v).deleteOnTermination !== false);
  const wrongAz = volumes.filter((v) => isPersistentVolume(v) && m.az(v) !== dbAz);
  const dbStores = m.neighbours(DB, 'instance-store');
  return result('database-ebs', label, [
    [!!db, db ? 'db-server exists.' : 'db-server must stay on the canvas.'],
    [volumes.length > 0, volumes.length ? `db-server is linked to ${volumes.map((v) => v.id).join(', ')}.` : 'Attach an EBS volume to db-server (draw an edge from the instance to the volume).'],
    [dbStores.length === 0, dbStores.length ? 'The database uses an Instance Store, which loses data when the instance stops. Use EBS.' : 'The database does not rely on ephemeral Instance Store.'],
    [wrongType.length === 0, wrongType.length ? `${wrongType.map((v) => `${v.id} is ${cfg(v).volumeType}`).join(', ')}: choose gp3 or io2 for a relational database (st1 is throughput-optimized HDD).` : 'Volume type is gp3 or io2.'],
    [wrongAz.length === 0, wrongAz.length ? `${wrongAz.map((v) => v.id).join(', ')} is not in ${dbAz}. EBS volumes only attach to instances in their own AZ.` : 'The volume sits in the same AZ as the database.'],
    [deletes.length === 0, deletes.length ? `${deletes.map((v) => v.id).join(', ')} is set to delete on termination, so the data disappears with the instance. Clear "Delete on instance termination".` : 'Delete on termination is off.'],
    [good.length > 0, good.length ? `${good[0].id} is a persistent ${cfg(good[0]).volumeType} volume that survives termination.` : 'No volume meets all the requirements yet.'],
  ]);
}

export function checkSnapshotMigration(m: Model): ChallengeCheck {
  const label = 'EBS data reaches us-east-1b through a snapshot: legacy volume → EBS Snapshot → new volume in us-east-1b.';
  const legacy = m.byId.get(LEGACY);
  const legacyAz = m.az(legacy);
  const snaps = m.ofType('ebs-snapshot');
  const fromLegacy = snaps.filter((s) => m.edges.some((e) => e.source === LEGACY && e.target === s.id));
  const restored = fromLegacy.flatMap((s) => m.edges.filter((e) => e.source === s.id).map((e) => m.byId.get(e.target)).filter((n): n is AppNode => n?.data.serviceType === 'ebs' && n.id !== LEGACY));
  const inB = restored.filter((v) => m.az(v) === 'us-east-1b');
  const direct = m.edges.filter((e) => {
    const a = m.byId.get(e.source); const b = m.byId.get(e.target);
    return a?.data.serviceType === 'ebs' && b?.data.serviceType === 'ebs';
  });
  const cross = crossAzAttachments(m);
  return result('snapshot-restore', label, [
    [!!legacy && legacyAz === 'us-east-1a', legacy ? (legacyAz === 'us-east-1a' ? 'legacy-data-vol is the us-east-1a source volume.' : 'legacy-data-vol must stay in us-east-1a.') : 'Keep legacy-data-vol on the canvas as the source.'],
    [direct.length === 0, direct.length ? 'A volume is linked straight to another volume. EBS cannot be copied or attached across AZs directly: go through a snapshot.' : 'No direct volume-to-volume copy.'],
    [cross.length === 0, cross.length ? `${cross.join('; ')}. EBS volumes are AZ-locked and cannot attach across AZs.` : 'No EBS volume is attached across AZs.'],
    [fromLegacy.length > 0, fromLegacy.length ? `${fromLegacy[0].id} captures legacy-data-vol.` : 'Add an EBS Snapshot and draw an edge legacy-data-vol → snapshot.'],
    [restored.length > 0, restored.length ? `A volume is restored from the snapshot (${restored.map((v) => v.id).join(', ')}).` : 'Draw an edge from the snapshot to a new EBS volume to restore it.'],
    [inB.length > 0, inB.length ? `${inB[0].id} is in us-east-1b.` : restored.length ? `The restored volume is in ${restored.map((v) => m.az(v) ?? 'no AZ').join(', ')}, not us-east-1b. Place it inside subnet-1b.` : 'The restored volume must be placed in subnet-1b (us-east-1b).'],
  ]);
}

export function evaluateChallenge12(nodes: AppNode[], edges: AppEdge[]): ChallengeEvaluation {
  const m = new Model(nodes, edges);
  const checks = [checkSharedEfs(m), checkDatabaseVolume(m), checkSnapshotMigration(m)];
  const n = checks.filter((c) => c.passed).length;
  return { passed: n === checks.length, score: Math.round((n / checks.length) * 100), checks };
}

export function summarizeStorage(nodes: AppNode[], edges: AppEdge[]) {
  const m = new Model(nodes, edges);
  const efs = m.ofType('efs').find((e) => WEBS.every((w) => m.linked(w, e.id)));
  const dbVol = m.neighbours(DB, 'ebs')[0];
  return {
    uploads: efs ? 'Shared EFS' : m.ofType('instance-store').length ? 'Instance Store (ephemeral)' : 'None',
    dbDisk: dbVol ? `${String(cfg(dbVol).volumeType).toUpperCase()} · ${cfg(dbVol).deleteOnTermination === false ? 'kept on termination' : 'deleted on termination'}` : 'No volume',
    snapshots: String(m.ofType('ebs-snapshot').length),
    azVolumes: [...new Set(m.ofType('ebs').map((v) => m.az(v)).filter(Boolean))].sort().join(', ') || 'none',
  };
}
