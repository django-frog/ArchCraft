import type { AppNode, AppEdge } from '../store/useArchStore';
import type { SecurityGroup, NaclRule, ResolverForwardingRule } from '../types/architecture';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';

type Ctx = { nodes: AppNode[]; edges: AppEdge[]; securityGroups: SecurityGroup[] };

function getNode(nodes: AppNode[], id: string): AppNode | undefined {
  return nodes.find((n) => n.id === id);
}

function getConfig(node: AppNode | undefined): Record<string, any> {
  return (node?.data.config as Record<string, any>) || {};
}

function norm(s: unknown): string {
  return String(s ?? '').trim().toLowerCase();
}

function asStringArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(',').map((x) => x.trim()).filter(Boolean);
  return [];
}

function isDnsPort(port: string): boolean {
  const p = String(port).trim().toLowerCase();
  return p === '53' || p === '53-53';
}
function isEphemeralPort(port: string): boolean {
  const p = String(port).trim().replace(/\s/g, '');
  return p === '1024-65535' || p === '1025-65535' || p === '32768-65535';
}
function isAllPort(port: string): boolean {
  const p = String(port).trim().toUpperCase();
  return p === 'ALL' || p === '*' || p === '0-65535';
}

function ruleProtocolMatches(ruleProto: string, expected: 'TCP' | 'UDP'): boolean {
  const p = String(ruleProto).toUpperCase();
  if (p === 'ALL' || p === 'TCP/UDP' || p === '-1') return true;
  return p === expected;
}

function naclHasAllow(rules: NaclRule[], direction: 'inbound' | 'outbound', cidrNeedle: string, portNeedle: 'dns' | 'ephemeral'): boolean {
  return rules.some((r) => {
    if (r.direction !== direction) return false;
    if (String(r.action).toUpperCase() !== 'ALLOW') return false;
    const cidr = String(r.cidr || '');
    const cidrOk = cidr === cidrNeedle || cidr === '0.0.0.0/0' || (cidrNeedle === '192.168.10.0/24' && (cidr === '192.168.10.0/24' || cidr === '192.168.10.0/24'));
    if (!cidrOk) return false;
    const port = String(r.portRange || '');
    const portOk = portNeedle === 'dns' ? (isDnsPort(port) || isAllPort(port)) : (isEphemeralPort(port) || isAllPort(port));
    if (!portOk) return false;
    // For DNS we need TCP/UDP coverage; for ephemeral also TCP/UDP/ALL acceptable
    if (portNeedle === 'dns') return ruleProtocolMatches(String(r.protocol), 'TCP') || ruleProtocolMatches(String(r.protocol), 'UDP');
    return ruleProtocolMatches(String(r.protocol), 'TCP') || ruleProtocolMatches(String(r.protocol), 'UDP');
  });
}

function naclDeniesCidr(rules: NaclRule[], direction: 'inbound' | 'outbound', cidr: string): boolean {
  // returns true if there is an explicit deny for the cidr or 0.0.0.0/0 that would block (and no allow before it - we don't have rule numbers, so treat any deny-all as risky only if no allow exists)
  // For this challenge we consider it bad if there's an ALLOW? No. "and does not block required cross-VPC traffic between 192.168.10.0/24 and 10.20.0.0/16"
  // We'll flag explicit DENY for 192.168.10.0/24/10.20.0.0/16 or a DENY ALL 0.0.0.0/0 without a matching allow for that specific port/proto case is hard. 
  // Simpler: ensure there is no DENY rule whose CIDR is the exact peer CIDR.
  return rules.some((r) => r.direction === direction && String(r.action).toUpperCase() === 'DENY' && String(r.cidr) === cidr);
}

function hasRoute(node: AppNode | undefined, destination: string, targetIncludes: string): boolean {
  const routes = Array.isArray(getConfig(node).routeTable) ? getConfig(node).routeTable : [];
  return routes.some((r: any) => norm(r?.destination) === norm(destination) && norm(r?.target).includes(norm(targetIncludes)));
}

function getResolverNodes(nodes: AppNode[], direction: 'inbound' | 'outbound'): AppNode[] {
  return nodes.filter((n) => n.data.serviceType === 'route53-resolver-endpoint' && norm(getConfig(n).direction) === direction);
}

function getNodeAz(nodes: AppNode[], nodeId: string): string {
  const n = getNode(nodes, nodeId);
  if (!n) return '';
  const az = String(getConfig(n).az || '');
  if (az) return az;
  // maybe subnet name encodes az
  if (nodeId.includes('1a') || norm(n.data.label).includes('1a')) return 'us-east-1a';
  if (nodeId.includes('1b') || norm(n.data.label).includes('1b')) return 'us-east-1b';
  return '';
}

function resolverCoversMultiAz(node: AppNode, nodes: AppNode[]): { ok: boolean; azs: string[]; subnets: string[] } {
  const cfg = getConfig(node);
  const subnetIds = asStringArray(cfg.subnetIds);
  const azsDirect = asStringArray(cfg.azs);
  const subnetAzs = subnetIds.map((id) => getNodeAz(nodes, id) || id);
  const allAzs = [...azsDirect, ...subnetAzs].map((a) => {
    const v = norm(a);
    if (v === 'aws-priv-1a' || v.includes('1a')) return 'us-east-1a';
    if (v === 'aws-priv-1b' || v.includes('1b')) return 'us-east-1b';
    return a;
  });
  const uniqueAzs = Array.from(new Set(allAzs.filter(Boolean)));
  const has1a = uniqueAzs.some((a) => norm(a).includes('us-east-1a') || norm(a) === 'aws-priv-1a');
  const has1b = uniqueAzs.some((a) => norm(a).includes('us-east-1b') || norm(a) === 'aws-priv-1b');
  const hasSub1a = subnetIds.some((s) => norm(s) === 'aws-priv-1a');
  const hasSub1b = subnetIds.some((s) => norm(s) === 'aws-priv-1b');
  const ok = (has1a && has1b) || (hasSub1a && hasSub1b) || uniqueAzs.length >= 2;
  return { ok, azs: uniqueAzs, subnets: subnetIds };
}

function resolverAllowsOnPremDns(node: AppNode, securityGroups: SecurityGroup[]): boolean {
  const cfg = getConfig(node);
  const cidr = String(cfg.allowedSourceCidr || '').trim();
  if (cidr === '192.168.10.0/24' || cidr === '192.168.10.0/0' || cidr === '10.20.0.0/16') {
    // allowedSourceCidr is informational; accept 192.168.10.0/24
    if (cidr === '192.168.10.0/24') return true;
  }
  // Also accept if attached SG allows DNS from on-prem CIDR
  const sgIds = Array.isArray(node.data.securityGroupIds) ? node.data.securityGroupIds : [];
  const sgs = securityGroups.filter((s) => sgIds.includes(s.id));
  const hasTcp = sgs.some((sg) => sg.rules.some((r) => r.direction === 'inbound' && (r.protocol === 'TCP' || r.protocol === 'ALL') && isDnsPort(r.portRange) && (r.sourceOrDest === '192.168.10.0/24' || r.sourceOrDest === 'sg-onprem-dns')));
  const hasUdp = sgs.some((sg) => sg.rules.some((r) => r.direction === 'inbound' && (r.protocol === 'UDP' || r.protocol === 'ALL') && isDnsPort(r.portRange) && (r.sourceOrDest === '192.168.10.0/24' || r.sourceOrDest === 'sg-onprem-dns')));
  const cidrOk = cidr === '192.168.10.0/24';
  return cidrOk || (hasTcp && hasUdp);
}

export function evaluateChallenge02({ nodes, edges, securityGroups }: Ctx): ChallengeEvaluation {
  void edges;
  const checks: ChallengeCheck[] = [];

  // 1) Peering routes
  const onprem = getNode(nodes, 'onprem-subnet-a') || getNode(nodes, 'onprem-rt') || getNode(nodes, 'onprem-sim-vpc');
  const aws1a = getNode(nodes, 'aws-priv-1a');
  const aws1b = getNode(nodes, 'aws-priv-1b');
  const onpremRouteOk = hasRoute(onprem, '10.20.0.0/16', 'peering-onprem-aws');
  const aws1aRouteOk = hasRoute(aws1a, '192.168.10.0/24', 'peering-onprem-aws');
  const aws1bRouteOk = hasRoute(aws1b, '192.168.10.0/24', 'peering-onprem-aws');
  const peeringNode = getNode(nodes, 'peering-onprem-aws');
  const peeringActive = norm(getConfig(peeringNode).status) === 'active' || !!peeringNode;
  checks.push({
    id: 'peering-routes',
    label: 'Bidirectional peering routes configured (10.20.0.0/16 and 192.168.10.0/24 via peering-onprem-aws).',
    passed: onpremRouteOk && aws1aRouteOk && aws1bRouteOk && peeringActive,
    detail: [
      onpremRouteOk ? '✅ onprem-subnet-a has 10.20.0.0/16 -> peering-onprem-aws' : '❌ onprem-subnet-a missing 10.20.0.0/16 -> peering-onprem-aws',
      aws1aRouteOk ? '✅ aws-priv-1a has 192.168.10.0/24 -> peering-onprem-aws' : '❌ aws-priv-1a missing 192.168.10.0/24 -> peering-onprem-aws',
      aws1bRouteOk ? '✅ aws-priv-1b has 192.168.10.0/24 -> peering-onprem-aws' : '❌ aws-priv-1b missing 192.168.10.0/24 -> peering-onprem-aws',
    ].join(' '),
  });

  // 2) Inbound resolver multi-AZ
  const inboundResolvers = getResolverNodes(nodes, 'inbound');
  const inboundOk = inboundResolvers.some((r) => {
    const cov = resolverCoversMultiAz(r, nodes);
    const dnsOk = resolverAllowsOnPremDns(r, securityGroups);
    return cov.ok && dnsOk;
  });
  const inboundDetail = inboundResolvers.length === 0
    ? '❌ No inbound Route 53 Resolver endpoint found. Add a route53-resolver-endpoint node with direction "inbound".'
    : inboundResolvers.map((r) => {
        const cov = resolverCoversMultiAz(r, nodes);
        const dnsOk = resolverAllowsOnPremDns(r, securityGroups);
        return `${r.data.label}: ${cov.ok ? '✅ Multi-AZ' : '❌ Not Multi-AZ'} (${cov.azs.join(', ') || cov.subnets.join(', ') || 'no placement'}), ${dnsOk ? '✅ allows DNS from 192.168.10.0/24' : '❌ does not allow DNS from 192.168.10.0/24 (set allowedSourceCidr or SG)'}`;
      }).join(' | ');
  checks.push({
    id: 'inbound-resolver-multiaz',
    label: 'Route 53 Inbound Resolver placed across >= 2 AZs in aws-app-vpc with DNS port 53 allowed from 192.168.10.0/24.',
    passed: inboundOk,
    detail: inboundDetail,
  });

  // 3) Outbound resolver + forwarding rule
  const outboundResolvers = getResolverNodes(nodes, 'outbound');
  const outboundOk = outboundResolvers.some((r) => {
    const cov = resolverCoversMultiAz(r, nodes);
    const rules = normalizeForwardingRules(getConfig(r).forwardingRules);
    const ruleOk = rules.some((fr) => norm(fr.domainName).replace(/\.$/, '') === 'corp.corpgrid.internal' && asStringArray(fr.targetIps).some((ip) => ip.trim() === '192.168.10.50'));
    return cov.ok && ruleOk;
  });
  const outboundDetail = outboundResolvers.length === 0
    ? '❌ No outbound Route 53 Resolver endpoint found. Add a route53-resolver-endpoint node with direction "outbound" and a forwarding rule.'
    : outboundResolvers.map((r) => {
        const cov = resolverCoversMultiAz(r, nodes);
        const rules = normalizeForwardingRules(getConfig(r).forwardingRules);
        const ruleOk = rules.some((fr) => norm(fr.domainName).replace(/\.$/, '') === 'corp.corpgrid.internal' && asStringArray(fr.targetIps).some((ip) => ip.trim() === '192.168.10.50'));
        const ruleText = rules.length ? rules.map((fr) => `${fr.domainName} -> ${fr.targetIps}`).join('; ') : 'no rules';
        return `${r.data.label}: ${cov.ok ? '✅ Multi-AZ' : '❌ Not Multi-AZ'} (${cov.azs.join(', ') || cov.subnets.join(', ') || 'no placement'}), ${ruleOk ? '✅ forwarding rule present' : '❌ missing forwarding rule corp.corpgrid.internal -> 192.168.10.50'} (${ruleText})`;
      }).join(' | ');
  checks.push({
    id: 'outbound-resolver-rule',
    label: 'Route 53 Outbound Resolver placed across >= 2 AZs in aws-app-vpc with forwarding rule corp.corpgrid.internal -> 192.168.10.50.',
    passed: outboundOk,
    detail: outboundDetail,
  });

  // 4) NACL ephemeral + DNS
  const naclNode = nodes.find((n) => n.data.serviceType === 'nacl' && (n.id === 'restricted-nacl' || norm(getConfig(n).attachedSubnetId) === 'aws-priv-1a' || norm(n.data.label).includes('restricted')));
  const naclRules = normalizeNaclRules(getConfig(naclNode).rules);
  const naclDnsIn = naclHasAllow(naclRules, 'inbound', '192.168.10.0/24', 'dns');
  const naclDnsOut = naclHasAllow(naclRules, 'outbound', '192.168.10.0/24', 'dns');
  const naclEphIn = naclHasAllow(naclRules, 'inbound', '192.168.10.0/24', 'ephemeral');
  const naclEphOut = naclHasAllow(naclRules, 'outbound', '192.168.10.0/24', 'ephemeral');
  const blocksPeer = naclDeniesCidr(naclRules, 'inbound', '192.168.10.0/24') || naclDeniesCidr(naclRules, 'outbound', '192.168.10.0/24');
  const naclOk = !!naclNode && naclDnsIn && naclDnsOut && naclEphIn && naclEphOut && !blocksPeer;
  checks.push({
    id: 'nacl-ephemeral-dns',
    label: 'NACL allows inbound and outbound DNS (port 53) plus ephemeral ports (1024-65535) for 192.168.10.0/24.',
    passed: naclOk,
    detail: !naclNode
      ? '❌ No restricted NACL node found (expected restricted-nacl attached to aws-priv-1a).'
      : [
          naclDnsIn ? '✅ inbound DNS 53 allowed' : '❌ missing inbound DNS 53 ALLOW for 192.168.10.0/24',
          naclDnsOut ? '✅ outbound DNS 53 allowed' : '❌ missing outbound DNS 53 ALLOW for 192.168.10.0/24',
          naclEphIn ? '✅ inbound ephemeral 1024-65535 allowed' : '❌ missing inbound ephemeral 1024-65535 ALLOW for 192.168.10.0/24',
          naclEphOut ? '✅ outbound ephemeral 1024-65535 allowed' : '❌ missing outbound ephemeral 1024-65535 ALLOW for 192.168.10.0/24',
          blocksPeer ? '❌ explicit DENY rule blocks 192.168.10.0/24' : '✅ no explicit DENY for 192.168.10.0/24',
        ].join(' '),
  });

  // 5) Scoped SGs
  const resolverSg = securityGroups.find((sg) => sg.id === 'sg-r53-resolver' || norm(sg.name).includes('resolver'));
  const appSg = securityGroups.find((sg) => sg.id === 'sg-aws-app' || norm(sg.name).includes('aws-app'));
  const onpremSg = securityGroups.find((sg) => sg.id === 'sg-onprem-dns' || norm(sg.name).includes('onprem'));
  const sgFindings: string[] = [];
  const sgOpenProblems: string[] = [];

  const checkSg = (name: string, sg: SecurityGroup | undefined, required: 'dns' | 'app' | 'onprem') => {
    if (!sg) { sgOpenProblems.push(`${name} missing`); sgFindings.push(`❌ ${name} not found`); return; }
    const hasOpenInbound = sg.rules.some((r) => r.direction === 'inbound' && r.sourceOrDest === '0.0.0.0/0');
    const hasOpenOutbound = sg.rules.some((r) => r.direction === 'outbound' && r.sourceOrDest === '0.0.0.0/0' && (isDnsPort(r.portRange) || r.portRange === 'ALL' || r.protocol === 'ALL'));
    const dnsInboundOk = sg.rules.some((r) => r.direction === 'inbound' && (r.protocol === 'TCP' || r.protocol === 'ALL') && (isDnsPort(r.portRange) || isAllPort(r.portRange)) && r.sourceOrDest !== '0.0.0.0/0');
    const dnsUdpInboundOk = sg.rules.some((r) => r.direction === 'inbound' && (r.protocol === 'UDP' || r.protocol === 'ALL') && (isDnsPort(r.portRange) || isAllPort(r.portRange)) && r.sourceOrDest !== '0.0.0.0/0');
    if (required === 'dns') {
      if (hasOpenInbound) sgOpenProblems.push(`${name} has inbound 0.0.0.0/0`);
      if (hasOpenOutbound) sgOpenProblems.push(`${name} has outbound 0.0.0.0/0`);
      if (!dnsInboundOk || !dnsUdpInboundOk) sgOpenProblems.push(`${name} missing scoped DNS TCP/UDP inbound rule`);
      sgFindings.push(`${!hasOpenInbound && !hasOpenOutbound && dnsInboundOk && dnsUdpInboundOk ? '✅' : '❌'} ${name} scoped for DNS (no 0.0.0.0/0, TCP/UDP 53 scoped)`);
      return;
    }
    // app/onprem: no 0.0.0.0/0 for internal hybrid traffic. Allow outbound 0.0.0.0/0? prompt says "avoid 0.0.0.0/0 for internal hybrid DNS/app traffic" - focus on DNS/app traffic; be reasonable.
    if (hasOpenInbound) sgOpenProblems.push(`${name} has inbound 0.0.0.0/0`);
    // for onprem/app, outbound 0.0.0.0/0 is a problem per prompt signal? "Security Groups avoid 0.0.0.0/0 for internal hybrid DNS/app traffic"
    const hasBroadOutbound = sg.rules.some((r) => r.direction === 'outbound' && r.sourceOrDest === '0.0.0.0/0');
    if (hasBroadOutbound) sgOpenProblems.push(`${name} has broad outbound 0.0.0.0/0`);
    sgFindings.push(`${!hasOpenInbound && !hasBroadOutbound ? '✅' : '❌'} ${name} avoids 0.0.0.0/0 for internal hybrid traffic`);
  };

  checkSg('sg-r53-resolver', resolverSg, 'dns');
  checkSg('sg-aws-app', appSg, 'app');
  checkSg('sg-onprem-dns', onpremSg, 'onprem');

  // Also check any resolver endpoint node's attached SGs
  const resolverEndpointNodes = [...inboundResolvers, ...outboundResolvers];
  for (const rn of resolverEndpointNodes) {
    const ids = Array.isArray(rn.data.securityGroupIds) ? rn.data.securityGroupIds : [];
    ids.forEach((id) => {
      const sg = securityGroups.find((s) => s.id === id);
      if (sg && sg.id !== 'sg-r53-resolver') checkSg(sg.name, sg, 'dns');
    });
  }

  checks.push({
    id: 'scoped-sg',
    label: 'Security Groups avoid 0.0.0.0/0 for internal hybrid DNS/app traffic.',
    passed: sgOpenProblems.length === 0,
    detail: sgFindings.join(' '),
  });

  const passedCount = checks.filter((c) => c.passed).length;
  return { passed: passedCount === checks.length, score: Math.round((passedCount / checks.length) * 100), checks };
}

function normalizeForwardingRules(value: unknown): ResolverForwardingRule[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
    .map((r, i) => ({
      id: String(r.id ?? `fr-${i + 1}`),
      domainName: String(r.domainName ?? ''),
      targetIps: Array.isArray(r.targetIps) ? r.targetIps.join(', ') : String(r.targetIps ?? ''),
    }));
}

function normalizeNaclRules(value: unknown): NaclRule[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
    .map((r, i) => ({
      id: String(r.id ?? `nacl-${i + 1}`),
      direction: r.direction === 'outbound' ? 'outbound' : 'inbound',
      protocol: (['TCP', 'UDP', 'TCP/UDP', 'ALL'].includes(String(r.protocol)) ? String(r.protocol) : 'TCP/UDP') as NaclRule['protocol'],
      portRange: String(r.portRange ?? 'ALL'),
      cidr: String(r.cidr ?? '0.0.0.0/0'),
      action: r.action === 'DENY' ? 'DENY' : 'ALLOW',
      description: r.description ? String(r.description) : undefined,
    }));
}
