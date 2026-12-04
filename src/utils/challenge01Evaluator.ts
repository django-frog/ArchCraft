import type { AppEdge, AppNode } from '../store/useArchStore';
import type { SecurityGroup, SecurityRule } from '../types/architecture';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import { CHALLENGE_01_VPC_ID } from '../data/challenge01';
import { subnetAzs } from './vpcGraph';

/**
 * Deterministic, pure evaluator for SAA-C03 Challenge 01.
 *
 * It reads only graph structure and AWS metadata (parent containers, subnet
 * route tables, resource config, edges, security group rules). It never looks
 * at node coordinates or user-typed names, and has no time/random/UI inputs.
 */

type Config = Record<string, any>;

export interface Challenge01Context {
  nodes: AppNode[];
  edges: AppEdge[];
  securityGroups: SecurityGroup[];
}

export interface Challenge01Check extends ChallengeCheck {
  /** Specific, actionable findings behind a failing check. */
  issues: string[];
}

const OPEN_CIDRS = new Set(['0.0.0.0/0', '::/0']);
const MIN_AZS = 2;

// ---------------------------------------------------------------- graph helpers

const cfg = (node: AppNode | undefined): Config => (node?.data.config as Config | undefined) ?? {};
const num = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'string' && value.trim() === '' ? NaN : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const ofType = (nodes: AppNode[], type: string) => nodes.filter((node) => node.data.serviceType === type);
const strList = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((item) => String(item)).filter(Boolean) : [];

function ancestors(node: AppNode, byId: Map<string, AppNode>): AppNode[] {
  const chain: AppNode[] = [];
  const seen = new Set<string>([node.id]);
  let cursor = node.parentId ? byId.get(node.parentId) : undefined;
  while (cursor && !seen.has(cursor.id)) {
    chain.push(cursor);
    seen.add(cursor.id);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }
  return chain;
}

interface Model {
  nodes: AppNode[];
  edges: AppEdge[];
  byId: Map<string, AppNode>;
  vpc: AppNode | undefined;
  /** Every subnet that sits inside prod-vpc. */
  subnets: AppNode[];
  subnetById: Map<string, AppNode>;
  igwIds: Set<string>;
  natIds: Set<string>;
}

function buildModel(nodes: AppNode[], edges: AppEdge[]): Model {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const vpc = nodes.find((node) => node.id === CHALLENGE_01_VPC_ID && node.data.serviceType === 'vpc');
  const inVpc = (node: AppNode) => !!vpc && ancestors(node, byId).some((parent) => parent.id === vpc.id);
  const subnets = ofType(nodes, 'subnet').filter(inVpc);
  return {
    nodes,
    edges,
    byId,
    vpc,
    subnets,
    subnetById: new Map(subnets.map((subnet) => [subnet.id, subnet])),
    igwIds: new Set(ofType(nodes, 'igw').filter(inVpc).map((node) => node.id)),
    natIds: new Set(ofType(nodes, 'nat-gateway').filter(inVpc).map((node) => node.id)),
  };
}

type RouteKind = 'igw' | 'nat' | 'other';

function routeKind(target: string, model: Model): RouteKind {
  const value = target.trim().toLowerCase();
  if (model.igwIds.has(target) || value === 'igw' || value.startsWith('igw-')) return 'igw';
  if (model.natIds.has(target) || value === 'nat-gw' || value.startsWith('nat-')) return 'nat';
  return 'other';
}

/** The kind of target a subnet's 0.0.0.0/0 route points at, if any. */
function defaultRoute(subnet: AppNode, model: Model): RouteKind | null {
  const routes = Array.isArray(cfg(subnet).routeTable) ? (cfg(subnet).routeTable as Config[]) : [];
  const kinds = routes
    .filter((route) => String(route?.destination ?? '').trim() === '0.0.0.0/0')
    .map((route) => routeKind(String(route?.target ?? ''), model));
  if (kinds.includes('igw')) return 'igw'; // an IGW route always makes the subnet public
  if (kinds.includes('nat')) return 'nat';
  return kinds.length ? 'other' : null;
}

const isPublicSubnet = (subnet: AppNode, model: Model) =>
  model.igwIds.size > 0 && defaultRoute(subnet, model) === 'igw';

/**
 * Subnets a resource occupies: the subnet it is dropped into plus any extra
 * subnets selected in its inspector (ALB subnets, ASG zones, DB subnet group).
 */
function placement(node: AppNode, model: Model): AppNode[] {
  const ids = new Set<string>(strList(cfg(node).subnetIds));
  for (const parent of ancestors(node, model.byId)) {
    if (parent.data.serviceType === 'subnet') ids.add(parent.id);
  }
  return [...ids]
    .map((id) => model.subnetById.get(id))
    .filter((subnet): subnet is AppNode => !!subnet)
    .sort((a, b) => a.id.localeCompare(b.id));
}

const azOf = (subnet: AppNode) => subnetAzs(subnet).join(' + ');
const distinctAzs = (subnets: AppNode[]) => [...new Set(subnets.flatMap(subnetAzs))].sort();
const describe = (subnets: AppNode[]) =>
  subnets.length ? subnets.map((s) => `${s.data.label} (${azOf(s) || 'no AZ'})`).join(', ') : 'none';

function connected(a: AppNode, b: AppNode, edges: AppEdge[]): boolean {
  return edges.some(
    (edge) => (edge.source === a.id && edge.target === b.id) || (edge.source === b.id && edge.target === a.id)
  );
}

// ------------------------------------------------------------ subnet roles

type Role = 'app' | 'data' | 'public';

/**
 * A subnet's tier is decided by what it hosts first, then by its "purpose"
 * setting, then by how it routes (isolated = data, NAT egress = application).
 */
function subnetRole(subnet: AppNode, model: Model): Role {
  if (isPublicSubnet(subnet, model)) return 'public';

  const hosts = (type: string) => ofType(model.nodes, type).some((node) => placement(node, model).includes(subnet));
  if (hosts('asg') || hosts('ec2')) return 'app';
  if (hosts('rds')) return 'data';

  const purpose = String(cfg(subnet).purpose ?? '');
  if (purpose === 'Application') return 'app';
  if (purpose === 'Data') return 'data';

  return defaultRoute(subnet, model) === null ? 'data' : 'app';
}

const isIsolated = (subnet: AppNode, model: Model) => {
  const route = defaultRoute(subnet, model);
  return route === null;
};

// ------------------------------------------------------------ security groups

const sgsOf = (node: AppNode, groups: SecurityGroup[]) =>
  groups.filter((group) => (node.data.securityGroupIds ?? []).includes(group.id));

function parsePortRanges(range: string): Array<[number, number]> {
  const text = range.trim().toUpperCase();
  if (text === 'ALL' || text === '*' || text === '') return [[0, 65535]];
  const out: Array<[number, number]> = [];
  for (const part of text.split(',')) {
    const [lo, hi] = part.split('-').map((value) => value.trim());
    if (!/^\d+$/.test(lo ?? '')) continue;
    out.push([Number(lo), /^\d+$/.test(hi ?? '') ? Number(hi) : Number(lo)]);
  }
  return out;
}

function ruleCoversPort(rule: SecurityRule, port: number): boolean {
  if (rule.protocol !== 'TCP' && rule.protocol !== 'ALL') return false;
  if (rule.protocol === 'ALL') return true;
  return parsePortRanges(rule.portRange).some(([lo, hi]) => port >= lo && port <= hi);
}

/** True for a rule that opens every port (ALL protocol, ALL / 0-65535 ports). */
function ruleIsWideOpen(rule: SecurityRule): boolean {
  if (rule.protocol === 'ALL') return true;
  return parsePortRanges(rule.portRange).some(([lo, hi]) => lo <= 0 && hi >= 65535);
}

const isExactPort = (rule: SecurityRule, port: number) => {
  const ranges = parsePortRanges(rule.portRange);
  return rule.protocol === 'TCP' && ranges.length > 0 && ranges.every(([lo, hi]) => lo === port && hi === port);
};

type Source = { kind: 'cidr'; cidr: string } | { kind: 'sg'; sgId: string } | { kind: 'unresolved' };

function ruleSource(rule: SecurityRule, groups: SecurityGroup[]): Source {
  if (rule.sourceSecurityGroupId) {
    return groups.some((group) => group.id === rule.sourceSecurityGroupId)
      ? { kind: 'sg', sgId: rule.sourceSecurityGroupId }
      : { kind: 'unresolved' };
  }
  const raw = rule.sourceOrDest.trim();
  const legacy = groups.find((group) => group.id === raw || group.name === raw);
  if (legacy) return { kind: 'sg', sgId: legacy.id };
  return { kind: 'cidr', cidr: raw };
}

const inboundRules = (groups: SecurityGroup[]) =>
  groups.flatMap((group) => group.rules.filter((rule) => rule.direction === 'inbound').map((rule) => ({ group, rule })));

// ----------------------------------------------------------------- the checks

function result(id: string, label: string, issues: string[], okDetail: string): Challenge01Check {
  const passed = issues.length === 0;
  return { id, label, passed, detail: passed ? okDetail : issues.join(' '), issues };
}

export function checkMultiAzPublicSubnets(ctx: Challenge01Context): Challenge01Check {
  const model = buildModel(ctx.nodes, ctx.edges);
  const label = '2+ Public Subnets across 2+ AZs routed to an Internet Gateway';
  const issues: string[] = [];
  if (!model.vpc) {
    issues.push('prod-vpc is missing. Do not delete the primary VPC; restore it with Reset Challenge.');
    return result('multi-az-public-subnets', label, issues, '');
  }
  if (model.igwIds.size === 0) issues.push('No Internet Gateway is placed inside prod-vpc.');
  const publics = model.subnets.filter((subnet) => isPublicSubnet(subnet, model));
  const azs = distinctAzs(publics);
  if (publics.length === 0) issues.push('Found no public subnet; add one with a 0.0.0.0/0 → igw route (a Multi-AZ subnet counts for each AZ it covers).');
  if (azs.length < MIN_AZS) issues.push(`Public subnets cover ${azs.length} AZ(s) (${azs.join(', ') || 'none'}); need 2 distinct AZs (two subnets, or one Multi-AZ subnet).`);
  return result('multi-az-public-subnets', label, issues, `Public subnets: ${describe(publics)}.`);
}

export function checkPrivateAppSubnets(ctx: Challenge01Context): Challenge01Check {
  const model = buildModel(ctx.nodes, ctx.edges);
  const label = '2+ Private App Subnets across 2+ AZs with no direct IGW route';
  const issues: string[] = [];
  if (!model.vpc) return result('private-app-subnets', label, ['prod-vpc is missing.'], '');
  const apps = model.subnets.filter((subnet) => subnetRole(subnet, model) === 'app');
  const azs = distinctAzs(apps);
  if (apps.length === 0) {
    issues.push('Found no private application subnet. A subnet counts only if its route table has no 0.0.0.0/0 → igw entry.');
  }
  if (azs.length < MIN_AZS) issues.push(`Application subnets cover ${azs.length} AZ(s); need 2 distinct AZs (two subnets, or one Multi-AZ subnet).`);
  const leaking = model.subnets.filter((s) => cfg(s).tier === 'Private' && defaultRoute(s, model) === 'igw');
  for (const subnet of leaking) {
    issues.push(`${subnet.data.label} is marked Private but routes 0.0.0.0/0 to an Internet Gateway.`);
  }
  return result('private-app-subnets', label, issues, `Private application subnets: ${describe(apps)}.`);
}

export function checkPrivateDataSubnets(ctx: Challenge01Context): Challenge01Check {
  const model = buildModel(ctx.nodes, ctx.edges);
  const label = '2+ Private Data Subnets across 2+ AZs';
  const issues: string[] = [];
  if (!model.vpc) return result('private-data-subnets', label, ['prod-vpc is missing.'], '');
  const data = model.subnets.filter((subnet) => subnetRole(subnet, model) === 'data');
  const azs = distinctAzs(data);
  if (data.length === 0) {
    issues.push('Found no isolated data subnet; it must be separate from the application subnets and have no 0.0.0.0/0 route (set Purpose = Data).');
  }
  if (azs.length < MIN_AZS) issues.push(`Data subnets cover ${azs.length} AZ(s); need 2 distinct AZs (two subnets, or one Multi-AZ subnet).`);
  for (const subnet of data) {
    if (!isIsolated(subnet, model)) issues.push(`${subnet.data.label} has a default route; data subnets must not.`);
  }
  return result('private-data-subnets', label, issues, `Private data subnets: ${describe(data)}.`);
}

export function checkAlbPlacement(ctx: Challenge01Context): Challenge01Check {
  const model = buildModel(ctx.nodes, ctx.edges);
  const label = 'Internet-facing ALB spanning 2+ Public Subnets across 2+ AZs';
  const albs = ofType(ctx.nodes, 'alb');
  if (albs.length === 0) return result('alb-placement', label, ['No Application Load Balancer exists.'], '');
  const asgs = ofType(ctx.nodes, 'asg');

  let best: string[] | null = null;
  let okDetail = '';
  for (const alb of albs) {
    const issues: string[] = [];
    const placed = placement(alb, model);
    const publics = placed.filter((subnet) => isPublicSubnet(subnet, model));
    const azs = distinctAzs(publics);
    if (String(cfg(alb).scheme ?? 'internet-facing') !== 'internet-facing') issues.push(`${alb.data.label} is not internet-facing.`);
    if (azs.length < MIN_AZS) {
      issues.push(
        `${alb.data.label} spans ${publics.length} public subnet(s) in ${azs.length} AZ(s); select a public subnet in a second AZ under "Also attached to subnets", or place it in a Multi-AZ public subnet.`
      );
    }
    const privatePlaced = placed.filter((subnet) => !isPublicSubnet(subnet, model));
    if (privatePlaced.length) issues.push(`${alb.data.label} is also attached to non-public subnet(s): ${describe(privatePlaced)}.`);
    if (!asgs.some((asg) => connected(alb, asg, ctx.edges))) {
      issues.push(`${alb.data.label} does not forward to an Auto Scaling Group; draw an ALB → ASG connection.`);
    }
    if (issues.length === 0) {
      okDetail = `${alb.data.label} spans ${describe(publics)} and forwards to the ASG.`;
      best = [];
      break;
    }
    if (!best || issues.length < best.length) best = issues;
  }
  return result('alb-placement', label, best ?? [], okDetail);
}

function legacyPublicInstances(model: Model): AppNode[] {
  return ofType(model.nodes, 'ec2').filter((node) => {
    const publicIp = cfg(node).publicIp === true;
    const inPublicSubnet = placement(node, model).some((subnet) => isPublicSubnet(subnet, model));
    return publicIp || inPublicSubnet;
  });
}

export function checkStatelessAutoScaling(ctx: Challenge01Context): Challenge01Check {
  const model = buildModel(ctx.nodes, ctx.edges);
  const label = 'Auto Scaling Group (min ≥ 2) in Private App Subnets across 2+ AZs; legacy public EC2 removed';
  const asgs = ofType(ctx.nodes, 'asg');
  const legacy = legacyPublicInstances(model);
  const legacyIssues = legacy.map(
    (node) => `Standalone EC2 "${node.data.label}" still serves from a public subnet / public IP; delete it.`
  );
  if (asgs.length === 0) {
    return result('stateless-auto-scaling', label, ['No Auto Scaling Group exists.', ...legacyIssues], '');
  }

  let best: string[] | null = null;
  let okDetail = '';
  for (const asg of asgs) {
    const issues: string[] = [];
    const config = cfg(asg);
    const placed = placement(asg, model);
    const azs = distinctAzs(placed);
    const publicPlaced = placed.filter((subnet) => isPublicSubnet(subnet, model));
    const min = num(config.minCapacity);
    const desired = num(config.desiredCapacity);
    const max = num(config.maxCapacity);
    if (azs.length < MIN_AZS) {
      issues.push(`${asg.data.label} spans ${placed.length} subnet(s) in ${azs.length} AZ(s); tick a second private app subnet under "Also spans subnets", or place it in a Multi-AZ app subnet.`);
    }
    if (publicPlaced.length) issues.push(`${asg.data.label} launches into public subnet(s): ${describe(publicPlaced)}.`);
    const nonApp = placed.filter((subnet) => subnetRole(subnet, model) !== 'app' && !isPublicSubnet(subnet, model));
    if (nonApp.length) issues.push(`${asg.data.label} shares data-tier subnet(s): ${describe(nonApp)}.`);
    if (min < 2) issues.push(`minCapacity is ${min}; need ≥ 2 so one AZ loss never takes you to zero.`);
    if (desired < 2) issues.push(`desiredCapacity is ${desired}; need ≥ 2.`);
    if (max < 4) issues.push(`maxCapacity is ${max}; need ≥ 4 headroom for traffic bursts.`);
    if (min > desired || desired > max) issues.push('Capacity must satisfy min ≤ desired ≤ max.');
    if (issues.length === 0) {
      okDetail = `${asg.data.label} runs ${min}/${desired}/${max} (min/desired/max) across ${describe(placed)}.`;
      best = [];
      break;
    }
    if (!best || issues.length < best.length) best = issues;
  }
  const issues = [...(best ?? []), ...legacyIssues];
  return result('stateless-auto-scaling', label, issues, okDetail + ' Legacy public EC2 removed.');
}

export function checkDecoupledStorage(ctx: Challenge01Context): Challenge01Check {
  const model = buildModel(ctx.nodes, ctx.edges);
  const label = 'Externalized state via S3 (or Multi-AZ EFS) connected to the application tier';
  const asgs = ofType(ctx.nodes, 'asg');
  if (asgs.length === 0) {
    return result('decoupled-storage', label, ['No Auto Scaling Group to attach shared storage to.'], '');
  }
  const buckets = ofType(ctx.nodes, 's3').filter((bucket) => asgs.some((asg) => connected(bucket, asg, ctx.edges)));
  if (buckets.length > 0) {
    return result('decoupled-storage', label, [], `S3 bucket "${buckets[0].data.label}" holds user media; compute keeps no local state.`);
  }
  const issues: string[] = [];
  const efsList = ofType(ctx.nodes, 'efs').filter((efs) => asgs.some((asg) => connected(efs, asg, ctx.edges)));
  for (const efs of efsList) {
    const azs = distinctAzs(placement(efs, model));
    if (azs.length >= MIN_AZS) {
      return result('decoupled-storage', label, [], `EFS "${efs.data.label}" has mount targets in ${azs.join(', ')}.`);
    }
    issues.push(`EFS "${efs.data.label}" has mount targets in ${azs.length} AZ(s); it needs 2.`);
  }
  if (issues.length === 0) issues.push('No S3 bucket (or Multi-AZ EFS) is connected to the Auto Scaling Group; draw ASG ↔ S3.');
  return result('decoupled-storage', label, issues, '');
}

const isMultiAz = (config: Config) =>
  config.multiAz === true || String(config.deploymentOption ?? '').startsWith('Multi-AZ');

export function checkMultiAzRds(ctx: Challenge01Context): Challenge01Check {
  const model = buildModel(ctx.nodes, ctx.edges);
  const label = 'RDS in Private Data Subnets with Multi-AZ = true and Publicly Accessible = false';
  const databases = ofType(ctx.nodes, 'rds');
  if (databases.length === 0) return result('multi-az-rds', label, ['No Amazon RDS instance exists.'], '');

  let best: string[] | null = null;
  let okDetail = '';
  for (const db of databases) {
    const issues: string[] = [];
    const config = cfg(db);
    const placed = placement(db, model);
    const azs = distinctAzs(placed);
    const notData = placed.filter((subnet) => subnetRole(subnet, model) !== 'data');
    if (azs.length < MIN_AZS) {
      issues.push(`${db.data.label} DB subnet group covers ${placed.length} subnet(s) / ${azs.length} AZ(s); select a data subnet in a second AZ, or use a Multi-AZ data subnet.`);
    }
    if (notData.length) issues.push(`${db.data.label} is placed outside the private data subnets: ${describe(notData)}.`);
    if (!isMultiAz(config)) issues.push(`${db.data.label} is Single-AZ; choose a Multi-AZ deployment option.`);
    if (config.publiclyAccessible === true) issues.push(`${db.data.label} is Publicly Accessible; turn it off.`);
    if (issues.length === 0) {
      okDetail = `${db.data.label} is Multi-AZ and private in ${describe(placed)}.`;
      best = [];
      break;
    }
    if (!best || issues.length < best.length) best = issues;
  }
  return result('multi-az-rds', label, best ?? [], okDetail);
}

export function checkSecurityGroupChaining(ctx: Challenge01Context): Challenge01Check {
  const label = 'Strict SG chaining: 0.0.0.0/0 → alb-sg → app-sg → db-sg, and no open port 22';
  const groups = ctx.securityGroups;
  const issues: string[] = [];

  const albs = ofType(ctx.nodes, 'alb');
  const asgs = ofType(ctx.nodes, 'asg');
  const dbs = ofType(ctx.nodes, 'rds');
  const albSgs = [...new Map(albs.flatMap((n) => sgsOf(n, groups)).map((g) => [g.id, g])).values()];
  const appSgs = [...new Map(asgs.flatMap((n) => sgsOf(n, groups)).map((g) => [g.id, g])).values()];
  const dbSgs = [...new Map(dbs.flatMap((n) => sgsOf(n, groups)).map((g) => [g.id, g])).values()];
  const ids = (list: SecurityGroup[]) => new Set(list.map((g) => g.id));
  const albIds = ids(albSgs);
  const appIds = ids(appSgs);
  const dbIds = ids(dbSgs);

  // alb-sg: HTTP + HTTPS from the internet.
  if (albSgs.length === 0) {
    issues.push('The ALB has no security group (alb-sg) attached.');
  } else {
    const albRules = inboundRules(albSgs);
    for (const port of [80, 443]) {
      const open = albRules.some(
        ({ rule }) => ruleCoversPort(rule, port) && (() => {
          const source = ruleSource(rule, groups);
          return source.kind === 'cidr' && OPEN_CIDRS.has(source.cidr);
        })()
      );
      if (!open) issues.push(`alb-sg does not allow TCP ${port} from 0.0.0.0/0.`);
    }
  }

  // app-sg: only from alb-sg.
  if (appSgs.length === 0) {
    issues.push('The Auto Scaling Group has no security group (app-sg) attached.');
  } else {
    const appRules = inboundRules(appSgs);
    let fromAlb = false;
    for (const { group, rule } of appRules) {
      const source = ruleSource(rule, groups);
      if (source.kind === 'cidr') {
        issues.push(
          OPEN_CIDRS.has(source.cidr)
            ? `${group.name} allows ${rule.portRange} from ${source.cidr}; app tier must only accept the ALB's security group.`
            : `${group.name} allows ${rule.portRange} from CIDR ${source.cidr}; reference alb-sg by security group instead of a CIDR.`
        );
      } else if (source.kind === 'unresolved') {
        issues.push(`${group.name} has a rule whose source security group no longer exists.`);
      } else if (!albIds.has(source.sgId)) {
        issues.push(`${group.name} allows ${rule.portRange} from a security group that is not the ALB's (alb-sg).`);
      } else if (ruleIsWideOpen(rule)) {
        issues.push(`${group.name} opens all ports to alb-sg; allow only the app's HTTP/HTTPS port.`);
      } else if (ruleCoversPort(rule, 80) || ruleCoversPort(rule, 443)) {
        fromAlb = true;
      }
    }
    if (!fromAlb) issues.push('app-sg has no inbound HTTP/HTTPS (80/443) rule whose source is alb-sg.');
  }

  // db-sg: 3306 only from app-sg.
  if (dbSgs.length === 0) {
    issues.push('The RDS instance has no security group (db-sg) attached.');
  } else {
    const dbRules = inboundRules(dbSgs);
    let fromApp = false;
    for (const { group, rule } of dbRules) {
      const source = ruleSource(rule, groups);
      if (source.kind === 'cidr') {
        issues.push(
          OPEN_CIDRS.has(source.cidr)
            ? `${group.name} allows ${rule.portRange} from ${source.cidr}; the database must never be open to the internet.`
            : `${group.name} allows ${rule.portRange} from CIDR ${source.cidr}; reference app-sg by security group instead of a CIDR.`
        );
      } else if (source.kind === 'unresolved') {
        issues.push(`${group.name} has a rule whose source security group no longer exists.`);
      } else if (!appIds.has(source.sgId)) {
        issues.push(`${group.name} allows ${rule.portRange} from a security group that is not the app tier's (app-sg).`);
      } else if (!isExactPort(rule, 3306)) {
        issues.push(`${group.name} allows ${rule.protocol} ${rule.portRange} from app-sg; allow only TCP 3306.`);
      } else {
        fromApp = true;
      }
    }
    if (!fromApp) issues.push('db-sg has no inbound TCP 3306 rule whose source is app-sg.');
  }

  // Each tier needs its own group, otherwise "chaining" is meaningless.
  const shared = [...albIds].some((id) => appIds.has(id) || dbIds.has(id)) || [...appIds].some((id) => dbIds.has(id));
  if (shared) issues.push('The ALB, app tier and database must each use a separate security group.');

  // No SSH from the internet, and no open database port, anywhere.
  for (const { group, rule } of inboundRules(groups)) {
    const source = ruleSource(rule, groups);
    if (source.kind !== 'cidr' || !OPEN_CIDRS.has(source.cidr)) continue;
    if (ruleCoversPort(rule, 22)) {
      issues.push(`${group.name} exposes port 22 (SSH) to ${source.cidr}; use SSM Session Manager or remove it.`);
    }
    if (ruleCoversPort(rule, 3306) && !albIds.has(group.id)) {
      issues.push(`${group.name} exposes port 3306 (MySQL) to ${source.cidr}.`);
    }
  }

  return result(
    'security-group-chaining',
    label,
    [...new Set(issues)],
    'alb-sg accepts 80/443 from the internet, app-sg accepts only alb-sg, db-sg accepts only 3306 from app-sg, and SSH is closed.'
  );
}

export const CHALLENGE_01_CHECKS = [
  checkMultiAzPublicSubnets,
  checkPrivateAppSubnets,
  checkPrivateDataSubnets,
  checkAlbPlacement,
  checkStatelessAutoScaling,
  checkDecoupledStorage,
  checkMultiAzRds,
  checkSecurityGroupChaining,
] as const;

export function evaluateChallenge01(
  nodes: AppNode[],
  edges: AppEdge[],
  securityGroups: SecurityGroup[] = []
): ChallengeEvaluation & { checks: Challenge01Check[] } {
  const ctx: Challenge01Context = { nodes, edges, securityGroups };
  const checks = CHALLENGE_01_CHECKS.map((check) => check(ctx));
  const passedCount = checks.filter((check) => check.passed).length;
  const passed = passedCount === checks.length;
  return {
    passed,
    score: passed ? 100 : Math.round((passedCount / checks.length) * 100),
    checks,
  };
}

/** Facts about a graph shown in the before/after resilience comparison. */
export interface ResilienceSummary {
  azCount: number;
  computeMinimum: number;
  publicInstances: number;
  databaseMultiAz: boolean | null;
  natGateways: number;
}

export function summarizeResilience(nodes: AppNode[], edges: AppEdge[]): ResilienceSummary {
  const model = buildModel(nodes, edges);
  const workloadSubnets = new Map<string, AppNode>();
  const workloads = nodes.filter((node) => ['ec2', 'asg', 'alb', 'rds'].includes(node.data.serviceType));
  for (const node of workloads) for (const subnet of placement(node, model)) workloadSubnets.set(subnet.id, subnet);

  const standalone = ofType(nodes, 'ec2').reduce((sum, node) => sum + Math.max(1, num(cfg(node).count, 1)), 0);
  const asgMin = ofType(nodes, 'asg').reduce((sum, node) => sum + num(cfg(node).minCapacity), 0);
  const dbs = ofType(nodes, 'rds');
  return {
    azCount: distinctAzs([...workloadSubnets.values()]).length,
    computeMinimum: standalone + asgMin,
    publicInstances: legacyPublicInstances(model).length,
    databaseMultiAz: dbs.length ? dbs.every((db) => isMultiAz(cfg(db))) : null,
    natGateways: model.natIds.size + num(cfg(model.vpc).natGateways),
  };
}
