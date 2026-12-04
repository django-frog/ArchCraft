import type { AppEdge, AppNode } from '../store/useArchStore';
import type { NaclRule, ResolverForwardingRule, SecurityGroup, SecurityRule } from '../types/architecture';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import { cidrsOverlap, parseCidr } from './cidrValidator';
import { subnetAzs } from './vpcGraph';

/**
 * Deterministic, pure evaluator for SAA-C03 Challenge 02 (hybrid DNS).
 * It reads graph structure and resource metadata only; no coordinates, time or UI state.
 */

export interface Challenge02Context {
  nodes: AppNode[];
  edges: AppEdge[];
  securityGroups: SecurityGroup[];
}

type Config = Record<string, any>;

const ONPREM_VPC = 'onprem-sim-vpc';
const AWS_VPC = 'aws-app-vpc';
const PEERING = 'peering-onprem-aws';
const ONPREM_CIDR = '192.168.10.0/24';
const AWS_CIDR = '10.20.0.0/16';
const DNS_HOST = '192.168.10.50';
const FORWARDED_DOMAIN = 'corp.corpgrid.internal';
const NACL_SUBNET = 'aws-priv-1a';
const OPEN_CIDRS = new Set(['0.0.0.0/0', '::/0']);

const cfg = (node: AppNode | undefined): Config => (node?.data.config as Config | undefined) ?? {};
const norm = (value: unknown) => String(value ?? '').trim().toLowerCase();
const strList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.map((v) => String(v).trim()).filter(Boolean)
    : typeof value === 'string'
      ? value.split(',').map((v) => v.trim()).filter(Boolean)
      : [];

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

const subnetsIn = (vpcId: string, nodes: AppNode[]): AppNode[] => {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return nodes.filter(
    (n) => n.data.serviceType === 'subnet' && ancestors(n, byId).some((p) => p.id === vpcId && p.data.serviceType === 'vpc')
  );
};

/** True when `outer` fully contains `inner` (equal ranges count). */
function cidrContains(outer: string, inner: string): boolean {
  const a = parseCidr(outer);
  const b = parseCidr(inner);
  if (!a || !b) return false;
  return a.networkValue <= b.networkValue && a.broadcastValue >= b.broadcastValue;
}

function parsePorts(range: string): Array<[number, number]> {
  const text = range.trim().toUpperCase();
  if (text === 'ALL' || text === '*' || text === '') return [[0, 65535]];
  const out: Array<[number, number]> = [];
  for (const part of text.split(',')) {
    const [lo, hi] = part.split('-').map((v) => v.trim());
    if (!/^\d+$/.test(lo ?? '')) continue;
    out.push([Number(lo), /^\d+$/.test(hi ?? '') ? Number(hi) : Number(lo)]);
  }
  return out;
}

const portsCover = (range: string, lo: number, hi: number) =>
  parsePorts(range).some(([a, b]) => a <= lo && b >= hi);

/** Whether a protocol field (SG: TCP/UDP/ICMP/ALL, NACL adds TCP/UDP) covers `proto`. */
function protocolCovers(protocol: string, proto: 'TCP' | 'UDP'): boolean {
  const p = protocol.trim().toUpperCase();
  return p === 'ALL' || p === '-1' || p === 'TCP/UDP' || p === proto;
}

function result(id: string, label: string, findings: Array<[boolean, string]>): ChallengeCheck {
  return { id, label, passed: findings.every(([ok]) => ok), detail: findings.map(([ok, text]) => `${ok ? '✅' : '❌'} ${text}`).join(' ') };
}

// ------------------------------------------------------------- 1. peering routes

function routeVia(subnet: AppNode, destination: string): boolean {
  const routes: Config[] = Array.isArray(cfg(subnet).routeTable) ? cfg(subnet).routeTable : [];
  return routes.some((r) => norm(r?.destination) === destination && norm(r?.target) === PEERING);
}

export function checkPeeringRoutes({ nodes }: Challenge02Context): ChallengeCheck {
  const peering = nodes.find((n) => n.id === PEERING && n.data.serviceType === 'vpc-peering');
  const findings: Array<[boolean, string]> = [];
  const ends = [cfg(peering).requesterVpcId, cfg(peering).accepterVpcId];
  const peeringOk =
    !!peering && norm(cfg(peering).status) === 'active' && ends.includes(ONPREM_VPC) && ends.includes(AWS_VPC);
  findings.push([
    peeringOk,
    peeringOk ? `${PEERING} is active between ${ONPREM_VPC} and ${AWS_VPC}.` : `${PEERING} must exist, be active, and connect ${ONPREM_VPC} with ${AWS_VPC}.`,
  ]);

  const sides: Array<[string, string, string]> = [[ONPREM_VPC, AWS_CIDR, 'onprem-rt'], [AWS_VPC, ONPREM_CIDR, 'aws-priv-rt']];
  for (const [vpcId, destination, rtName] of sides) {
    const subnets = subnetsIn(vpcId, nodes);
    if (subnets.length === 0) {
      findings.push([false, `${vpcId} has no subnets to carry the ${rtName} route.`]);
      continue;
    }
    for (const subnet of subnets) {
      const ok = routeVia(subnet, destination);
      findings.push([ok, ok ? `${subnet.data.label} routes ${destination} via ${PEERING}.` : `${subnet.data.label} is missing ${destination} -> ${PEERING}.`]);
    }
  }
  return result('peering-routes', 'Bidirectional peering routes configured (10.20.0.0/16 and 192.168.10.0/24 via peering-onprem-aws).', findings);
}

// ------------------------------------------------------- 2/3. resolver endpoints

const resolversOf = (nodes: AppNode[], direction: 'inbound' | 'outbound') =>
  nodes.filter((n) => n.data.serviceType === 'route53-resolver-endpoint' && norm(cfg(n).direction) === direction);

/** Subnets (inside aws-app-vpc) the endpoint has ENIs in: its parent subnet plus selected subnets. */
function resolverSubnets(node: AppNode, nodes: AppNode[]): AppNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const inVpc = new Map(subnetsIn(AWS_VPC, nodes).map((s) => [s.id, s]));
  const ids = new Set(strList(cfg(node).subnetIds));
  for (const parent of ancestors(node, byId)) if (parent.data.serviceType === 'subnet') ids.add(parent.id);
  return [...ids].map((id) => inVpc.get(id)).filter((s): s is AppNode => !!s);
}

const azsOf = (subnets: AppNode[]) => [...new Set(subnets.flatMap(subnetAzs))].sort();

function groupsOf(node: AppNode, groups: SecurityGroup[]) {
  return groups.filter((g) => (node.data.securityGroupIds ?? []).includes(g.id));
}

type Source = { kind: 'cidr'; cidr: string } | { kind: 'sg'; sgId: string } | { kind: 'unresolved' };
function ruleSource(rule: SecurityRule, groups: SecurityGroup[]): Source {
  if (rule.sourceSecurityGroupId) {
    return groups.some((g) => g.id === rule.sourceSecurityGroupId) ? { kind: 'sg', sgId: rule.sourceSecurityGroupId } : { kind: 'unresolved' };
  }
  const raw = rule.sourceOrDest.trim();
  const legacy = groups.find((g) => g.id === raw || g.name === raw);
  return legacy ? { kind: 'sg', sgId: legacy.id } : { kind: 'cidr', cidr: raw };
}

/** Inbound TCP and UDP 53 from a scoped source: the on-prem range (or wider, but never open) or another SG. */
function sgAllowsOnPremDns(sgs: SecurityGroup[], all: SecurityGroup[]): boolean {
  const allows = (proto: 'TCP' | 'UDP') =>
    sgs.some((sg) =>
      sg.rules.some((rule) => {
        if (rule.direction !== 'inbound' || !protocolCovers(rule.protocol, proto) || !portsCover(rule.portRange, 53, 53)) return false;
        const source = ruleSource(rule, all);
        if (source.kind === 'sg') return true;
        return source.kind === 'cidr' && !OPEN_CIDRS.has(source.cidr) && cidrContains(source.cidr, ONPREM_CIDR);
      })
    );
  return allows('TCP') && allows('UDP');
}

function allowedFromOnPrem(node: AppNode, groups: SecurityGroup[]): boolean {
  const declared = String(cfg(node).allowedSourceCidr ?? '').trim();
  if (declared && !OPEN_CIDRS.has(declared) && cidrContains(declared, ONPREM_CIDR)) return true;
  return sgAllowsOnPremDns(groupsOf(node, groups), groups);
}

function describeResolver(node: AppNode, nodes: AppNode[]): string {
  return `${node.data.label} (${azsOf(resolverSubnets(node, nodes)).join(', ') || 'no subnets in aws-app-vpc'})`;
}

export function checkInboundResolverMultiAz({ nodes, securityGroups }: Challenge02Context): ChallengeCheck {
  const label = 'Route 53 Inbound Resolver placed across >= 2 AZs in aws-app-vpc with DNS port 53 allowed from 192.168.10.0/24.';
  const resolvers = resolversOf(nodes, 'inbound');
  if (resolvers.length === 0) {
    return result('inbound-resolver-multiaz', label, [[false, 'No inbound Route 53 Resolver endpoint exists. Add one with direction "inbound".']]);
  }
  const scored = resolvers.map((node) => ({
    node,
    azOk: azsOf(resolverSubnets(node, nodes)).length >= 2,
    dns: allowedFromOnPrem(node, securityGroups),
  }));
  const best = scored.find((s) => s.azOk && s.dns) ?? scored[0];
  return result('inbound-resolver-multiaz', label, [
    [best.azOk, `${describeResolver(best.node, nodes)} ${best.azOk ? 'spans 2+ AZs.' : 'must have ENIs in subnets across 2 distinct AZs of aws-app-vpc (select both aws-priv subnets, or a Multi-AZ subnet).'}`],
    [best.dns, best.dns ? 'DNS from 192.168.10.0/24 is allowed.' : 'DNS (TCP+UDP 53) from 192.168.10.0/24 is not allowed; set Allowed Source CIDR or attach a security group that allows it.'],
  ]);
}

const forwardsDomain = (rules: unknown): boolean =>
  (Array.isArray(rules) ? (rules as ResolverForwardingRule[]) : []).some(
    (rule) =>
      norm(rule.domainName).replace(/\.$/, '') === FORWARDED_DOMAIN && strList(rule.targetIps as unknown).includes(DNS_HOST)
  );

export function checkOutboundResolverAndRule({ nodes }: Challenge02Context): ChallengeCheck {
  const label = 'Route 53 Outbound Resolver placed across >= 2 AZs in aws-app-vpc with forwarding rule corp.corpgrid.internal -> 192.168.10.50.';
  const resolvers = resolversOf(nodes, 'outbound');
  if (resolvers.length === 0) {
    return result('outbound-resolver-rule', label, [[false, 'No outbound Route 53 Resolver endpoint exists. Add one with direction "outbound" and a forwarding rule.']]);
  }
  const scored = resolvers.map((node) => ({
    node,
    azOk: azsOf(resolverSubnets(node, nodes)).length >= 2,
    ruleOk: forwardsDomain(cfg(node).forwardingRules),
  }));
  const best = scored.find((s) => s.azOk && s.ruleOk) ?? scored[0];
  return result('outbound-resolver-rule', label, [
    [best.azOk, `${describeResolver(best.node, nodes)} ${best.azOk ? 'spans 2+ AZs.' : 'must have ENIs in subnets across 2 distinct AZs of aws-app-vpc.'}`],
    [best.ruleOk, best.ruleOk ? `Forwarding rule ${FORWARDED_DOMAIN} -> ${DNS_HOST} present.` : `Missing forwarding rule ${FORWARDED_DOMAIN} -> ${DNS_HOST}.`],
  ]);
}

// -------------------------------------------------------------------- 4. NACL

function findNacl(nodes: AppNode[]): AppNode | undefined {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const nacls = nodes.filter((n) => n.data.serviceType === 'nacl');
  const attached = (n: AppNode) => cfg(n).attachedSubnetId === NACL_SUBNET || ancestors(n, byId).some((p) => p.id === NACL_SUBNET);
  return nacls.find((n) => n.id === 'restricted-nacl') ?? nacls.find(attached);
}

/** An ALLOW rule in `direction` covering `proto` on [lo, hi] for the whole on-prem range. */
function naclAllows(rules: NaclRule[], direction: 'inbound' | 'outbound', proto: 'TCP' | 'UDP', lo: number, hi: number): boolean {
  return rules.some(
    (r) =>
      r.direction === direction &&
      norm(r.action) === 'allow' &&
      protocolCovers(String(r.protocol), proto) &&
      portsCover(String(r.portRange), lo, hi) &&
      cidrContains(String(r.cidr), ONPREM_CIDR)
  );
}

/** Specific DENY rules aimed at the peer ranges (a catch-all 0.0.0.0/0 deny is the normal final rule). */
const naclBlocksPeer = (rules: NaclRule[]): NaclRule[] =>
  rules.filter(
    (r) =>
      norm(r.action) === 'deny' &&
      !OPEN_CIDRS.has(String(r.cidr).trim()) &&
      (cidrsOverlap(String(r.cidr), ONPREM_CIDR) || cidrsOverlap(String(r.cidr), AWS_CIDR))
  );

export function checkNaclEphemeralAndDns({ nodes }: Challenge02Context): ChallengeCheck {
  const label = 'NACL allows inbound and outbound DNS (port 53) plus ephemeral ports (1024-65535) for 192.168.10.0/24.';
  const nacl = findNacl(nodes);
  if (!nacl) return result('nacl-ephemeral-dns', label, [[false, `No NACL attached to ${NACL_SUBNET} was found (expected restricted-nacl).`]]);
  const rules: NaclRule[] = Array.isArray(cfg(nacl).rules) ? cfg(nacl).rules : [];
  const blockers = naclBlocksPeer(rules);
  const needs: Array<['inbound' | 'outbound', number, number, string]> = [
    ['inbound', 53, 53, 'inbound DNS (TCP+UDP 53)'],
    ['outbound', 53, 53, 'outbound DNS (TCP+UDP 53)'],
    ['inbound', 1024, 65535, 'inbound ephemeral 1024-65535 (TCP+UDP)'],
    ['outbound', 1024, 65535, 'outbound ephemeral 1024-65535 (TCP+UDP)'],
  ];
  const findings: Array<[boolean, string]> = needs.map(([dir, lo, hi, text]) => {
    const ok = naclAllows(rules, dir, 'TCP', lo, hi) && naclAllows(rules, dir, 'UDP', lo, hi);
    return [ok, ok ? `${text} allowed for ${ONPREM_CIDR}.` : `Missing ALLOW for ${text} from/to ${ONPREM_CIDR}.`];
  });
  findings.push([
    blockers.length === 0,
    blockers.length === 0 ? 'No explicit DENY blocks the on-prem / AWS ranges.' : `Explicit DENY blocks ${blockers.map((b) => b.cidr).join(', ')}.`,
  ]);
  return result('nacl-ephemeral-dns', label, findings);
}

// ------------------------------------------------------------ 5. security groups

export function checkScopedDnsSecurityGroups({ nodes, securityGroups }: Challenge02Context): ChallengeCheck {
  const label = 'Security Groups avoid 0.0.0.0/0 for internal hybrid DNS/app traffic.';
  const resolvers = [...resolversOf(nodes, 'inbound'), ...resolversOf(nodes, 'outbound')];
  const findings: Array<[boolean, string]> = [];

  // In scope: every group attached to a resolver, EC2 or on-prem host, plus the lab's original groups.
  const scopeIds = new Set<string>(['sg-onprem-dns', 'sg-aws-app', 'sg-r53-resolver']);
  for (const node of nodes) {
    if (['route53-resolver-endpoint', 'ec2', 'onprem-host'].includes(node.data.serviceType)) {
      for (const id of node.data.securityGroupIds ?? []) scopeIds.add(id);
    }
  }
  for (const sg of securityGroups.filter((g) => scopeIds.has(g.id))) {
    const open = sg.rules.filter((r) => {
      const source = ruleSource(r, securityGroups);
      return source.kind === 'cidr' && OPEN_CIDRS.has(source.cidr);
    });
    findings.push([
      open.length === 0,
      open.length === 0
        ? `${sg.name} has no 0.0.0.0/0 rule.`
        : `${sg.name} has ${open.length} rule(s) open to ${open[0].sourceOrDest} (${open.map((r) => `${r.direction} ${r.portRange}`).join(', ')}); scope to ${ONPREM_CIDR} / ${AWS_CIDR} or a security group.`,
    ]);
  }

  // Resolver endpoints need a security group, and inbound ones must allow DNS from the peer.
  for (const node of resolvers) {
    const attached = groupsOf(node, securityGroups);
    if (attached.length === 0) {
      findings.push([false, `${node.data.label} has no security group attached; attach one that allows TCP/UDP 53.`]);
    } else if (norm(cfg(node).direction) === 'inbound') {
      const ok = sgAllowsOnPremDns(attached, securityGroups);
      findings.push([ok, ok ? `${node.data.label} security group allows TCP/UDP 53 from the peer.` : `${node.data.label} security group must allow inbound TCP and UDP 53 from ${ONPREM_CIDR} (CIDR or on-prem SG).`]);
    }
  }
  if (findings.length === 0) findings.push([false, 'No security groups found to evaluate.']);
  return result('scoped-sg', label, findings);
}

export const CHALLENGE_02_CHECKS = [
  checkPeeringRoutes,
  checkInboundResolverMultiAz,
  checkOutboundResolverAndRule,
  checkNaclEphemeralAndDns,
  checkScopedDnsSecurityGroups,
] as const;

export function evaluateChallenge02(ctx: Challenge02Context): ChallengeEvaluation {
  const checks = CHALLENGE_02_CHECKS.map((check) => check(ctx));
  const passedCount = checks.filter((c) => c.passed).length;
  return { passed: passedCount === checks.length, score: Math.round((passedCount / checks.length) * 100), checks };
}
