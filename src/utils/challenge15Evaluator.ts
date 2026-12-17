import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import { APP_NODES_15, VPC_CIDR_15, WEB_NODES_15 } from '../data/challenge15';
import { cidrsOverlap, formatUsableIpCount, isSubnetContainedInVpc, isValidCidr, parseCidr } from './cidrValidator';
import { checkResult } from './graphModel';
import { cfg, defaultRoute, indexNodes, nearestSubnet, subnetAzs, vpcOf } from './vpcGraph';

/** Deterministic evaluator for Daily Challenge 7 (public/private VPC tiers with a NAT Gateway). */

type Kind = 'public' | 'private';

function subnetsOf(nodes: AppNode[]) {
  const byId = indexNodes(nodes);
  return nodes.filter((n) => n.data.serviceType === 'subnet' && vpcOf(n, byId)).map((s) => {
    const route = defaultRoute(s, nodes);
    const kind: Kind = route?.kind === 'igw' ? 'public' : 'private';
    return { node: s, kind, route, azs: subnetAzs(s), cidr: String(cfg(s).cidr ?? '') };
  });
}

const usable = (cidr: string) => {
  const b = parseCidr(cidr);
  return b ? `${formatUsableIpCount(cidr)} (2^${32 - b.prefix} − 5 AWS-reserved)` : 'invalid CIDR';
};

export function checkSubnetLayout(nodes: AppNode[]): ChallengeCheck {
  const subs = subnetsOf(nodes);
  const pub = subs.filter((s) => s.kind === 'public');
  const priv = subs.filter((s) => s.kind === 'private');
  const azCount = (list: typeof subs) => new Set(list.flatMap((s) => s.azs)).size;
  const bad = subs.filter((s) => !isValidCidr(s.cidr) || !isSubnetContainedInVpc(s.cidr, VPC_CIDR_15));
  const overlaps: string[] = [];
  subs.forEach((a, i) => subs.slice(i + 1).forEach((b) => { if (isValidCidr(a.cidr) && isValidCidr(b.cidr) && cidrsOverlap(a.cidr, b.cidr)) overlaps.push(`${a.node.data.label} (${a.cidr}) and ${b.node.data.label} (${b.cidr})`); }));
  return checkResult('subnet-layout', 'At least two Public and two Private subnets across two AZs, valid and non-overlapping inside 10.0.0.0/16.', [
    [pub.length >= 2, `${pub.length} public subnet(s) (route 0.0.0.0/0 → Internet Gateway); need at least 2.`],
    [azCount(pub) >= 2, `Public subnets cover ${azCount(pub)} AZ(s); they must span at least 2.`],
    [priv.length >= 2, `${priv.length} private subnet(s) (no IGW route); need at least 2.`],
    [azCount(priv) >= 2, `Private subnets cover ${azCount(priv)} AZ(s); they must span at least 2.`],
    [bad.length === 0, bad.length ? `Invalid or out-of-range CIDR: ${bad.map((s) => `${s.node.data.label} ${s.cidr || '(empty)'}`).join(', ')}. Subnets must sit strictly inside ${VPC_CIDR_15}.` : `All subnet CIDRs are valid and inside ${VPC_CIDR_15}.`],
    [overlaps.length === 0, overlaps.length ? `Overlapping CIDRs: ${overlaps.join('; ')}.` : 'No overlapping CIDRs.'],
    [true, `Usable hosts (AWS reserves 5 IPs per subnet: network, VPC router, DNS, future use, broadcast): ${subs.map((s) => `${s.node.data.label} ${s.cidr} → ${usable(s.cidr)}`).join('; ') || 'none'}.`],
  ]);
}

export function checkWebTier(nodes: AppNode[]): ChallengeCheck {
  const byId = indexNodes(nodes);
  const findings: Array<[boolean, string]> = [];
  const azs = new Set<string>();
  for (const id of WEB_NODES_15) {
    const n = byId.get(id);
    const s = n ? nearestSubnet(n, byId) : undefined;
    const route = s ? defaultRoute(s, nodes) : null;
    const ok = !!s && route?.kind === 'igw';
    if (s) subnetAzs(s).forEach((a) => azs.add(a));
    findings.push([ok, !n ? `Keep ${id} on the canvas.` : !s ? `${id} is not inside a subnet.` : ok ? `${id} is in public subnet ${s.data.label}, routed 0.0.0.0/0 → Internet Gateway.` : `${id} is in ${s.data.label}, whose route table has no 0.0.0.0/0 → Internet Gateway route: it is not public.`]);
  }
  findings.push([azs.size >= 2, azs.size >= 2 ? 'Web servers are spread over two AZs.' : 'Put web-1 and web-2 in public subnets in different AZs.']);
  return checkResult('web-tier-public', 'Web tier sits in Public subnets with a route table 0.0.0.0/0 → Internet Gateway.', findings);
}

export function checkBackendAndNat(nodes: AppNode[]): ChallengeCheck {
  const byId = indexNodes(nodes);
  const nats = nodes.filter((n) => n.data.serviceType === 'nat-gateway');
  const findings: Array<[boolean, string]> = [];
  const natSubnet = (nat: AppNode) => nearestSubnet(nat, byId);
  const natInPublic = (nat: AppNode) => { const s = natSubnet(nat); return !!s && defaultRoute(s, nodes)?.kind === 'igw'; };
  findings.push([nats.length > 0, nats.length ? `${nats.length} NAT Gateway(s) on the canvas.` : 'Add a NAT Gateway: private instances need one to reach the internet for patches without being reachable from it.']);
  for (const nat of nats) {
    const s = natSubnet(nat);
    const ok = natInPublic(nat);
    findings.push([ok, !s ? `NAT Gateway ${nat.data.label} is not inside any subnet. Place it in a public subnet.` : ok ? `NAT Gateway ${nat.data.label} is in public subnet ${s.data.label}, so it can forward traffic to the Internet Gateway.` : `Routing loop / blackhole: NAT Gateway ${nat.data.label} is in ${s.data.label}, which has no route to the Internet Gateway. The private subnet sends 0.0.0.0/0 to the NAT, but the NAT's own default route cannot leave the VPC, so patch traffic is dropped. A NAT Gateway must live in a PUBLIC subnet.`]);
  }
  for (const id of APP_NODES_15) {
    const n = byId.get(id);
    const s = n ? nearestSubnet(n, byId) : undefined;
    const route = s ? defaultRoute(s, nodes) : null;
    const name = s?.data.label ?? '?';
    let ok = false; let msg: string;
    if (!n) msg = `Keep ${id} on the canvas.`;
    else if (!s) msg = `${id} is not inside a subnet.`;
    else if (route?.kind === 'igw') msg = `${id} is in ${name}, which routes 0.0.0.0/0 to the Internet Gateway: the backend is still directly exposed. Move it to a private subnet.`;
    else if (cfg(s).mapPublicIpOnLaunch !== false) msg = `${name} still has Map Public IP on Launch enabled: set it to false for private subnets.`;
    else if (cfg(n).publicIp === true) msg = `${id} has a public IP assigned. Turn "Assign Public IP" off.`;
    else if (route?.kind !== 'nat') msg = `${name} has no 0.0.0.0/0 → NAT Gateway route, so ${id} cannot download patches. Add the route to its route table.`;
    else if (!route.nat) msg = `${name}'s NAT route is ambiguous: target a specific NAT Gateway by its node id.`;
    else if (!natInPublic(route.nat)) msg = `${id} routes via NAT ${route.nat.data.label}, but that NAT is in a private subnet: routing loop / blackhole, no path to the Internet Gateway.`;
    else { ok = true; msg = `${id} is in private subnet ${name} (no public IP), reaching the internet through NAT ${route.nat.data.label} in a public subnet.`; }
    findings.push([ok, msg]);
  }
  return checkResult('backend-private-nat', 'Backend tier is in Private subnets routed 0.0.0.0/0 → NAT Gateway, and the NAT sits in a Public subnet.', findings);
}

export function evaluateChallenge15(nodes: AppNode[], _edges: AppEdge[]): ChallengeEvaluation {
  const checks = [checkSubnetLayout(nodes), checkWebTier(nodes), checkBackendAndNat(nodes)];
  const n = checks.filter((c) => c.passed).length;
  return { passed: n === checks.length, score: Math.round((n / checks.length) * 100), checks };
}

export function summarizeVpc(nodes: AppNode[]) {
  const subs = subnetsOf(nodes);
  const byId = indexNodes(nodes);
  const kindOf = (id: string) => { const n = byId.get(id); const s = n ? nearestSubnet(n, byId) : undefined; return s ? (subs.find((x) => x.node.id === s.id)?.kind ?? '?') : 'none'; };
  return {
    subnets: `${subs.filter((s) => s.kind === 'public').length} public · ${subs.filter((s) => s.kind === 'private').length} private`,
    web: [...WEB_NODES_15].map(kindOf).join(' / '),
    backend: [...APP_NODES_15].map(kindOf).join(' / '),
    nat: nodes.filter((n) => n.data.serviceType === 'nat-gateway').length ? `${nodes.filter((n) => n.data.serviceType === 'nat-gateway').length} NAT Gateway(s)` : 'None',
  };
}
