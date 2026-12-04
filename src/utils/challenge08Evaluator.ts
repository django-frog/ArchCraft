import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import { CHALLENGE_08_CGW_ID, CHALLENGE_08_VPC_ID } from '../data/challenge08';
import { cidrsOverlap } from './cidrValidator';
import { cfg, endpointService, indexNodes, norm, resolveRouteTarget, vpcOf } from './vpcGraph';

/** Deterministic, pure evaluator for SAA-C03 Challenge 08 (VPN, SSM, CloudWatch). */

export interface Challenge08Context {
  nodes: AppNode[];
  edges: AppEdge[];
}

const TELEMETRY = ['telemetry-node-1a', 'telemetry-node-1b'];
const PRIVATE_SUBNETS = ['ops-priv-1a', 'ops-priv-1b'];

const byType = (nodes: AppNode[], type: string) => nodes.filter((n) => n.data.serviceType === type);
const byId = (nodes: AppNode[], id: string) => nodes.find((n) => n.id === id);
const linked = (a: AppNode | undefined, b: AppNode | undefined, edges: AppEdge[]) =>
  !!a && !!b && edges.some((e) => (e.source === a.id && e.target === b.id) || (e.source === b.id && e.target === a.id));

function result(id: string, label: string, findings: Array<[boolean, string]>): ChallengeCheck {
  return { id, label, passed: findings.every(([ok]) => ok), detail: findings.map(([ok, t]) => `${ok ? '✅' : '❌'} ${t}`).join(' ') };
}

/** VPN gateways attached to ops-vpc (placed inside it) and linked to the customer gateway. */
function connectedGateway({ nodes, edges }: Challenge08Context): AppNode | undefined {
  const byIds = indexNodes(nodes);
  const cgw = byId(nodes, CHALLENGE_08_CGW_ID);
  const gateways = byType(nodes, 'vpn-gateway').filter((g) => vpcOf(g, byIds)?.id === CHALLENGE_08_VPC_ID);
  return gateways.find((g) => linked(g, cgw, edges) && cfg(g).vpnConnected === true && cfg(g).ipsecEncrypted === true) ?? undefined;
}

export function checkSiteToSiteVpn(ctx: Challenge08Context): ChallengeCheck {
  const { nodes, edges } = ctx;
  const label = 'Encrypted Site-to-Site VPN (VGW or Transit Gateway) connects onprem-branch-gw to ops-vpc.';
  const byIds = indexNodes(nodes);
  const cgw = byId(nodes, CHALLENGE_08_CGW_ID);
  const all = byType(nodes, 'vpn-gateway');
  const attached = all.filter((g) => vpcOf(g, byIds)?.id === CHALLENGE_08_VPC_ID);
  const g = attached.find((x) => linked(x, cgw, edges)) ?? attached[0];
  return result('site-to-site-vpn', label, [
    [!!cgw && cgw.data.serviceType === 'customer-gateway', cgw ? 'onprem-branch-gw is present.' : 'onprem-branch-gw is missing; use Reset Challenge.'],
    [!!byIds.get(CHALLENGE_08_VPC_ID), 'ops-vpc is present.'],
    [attached.length > 0, attached.length ? 'A VPN gateway is attached to ops-vpc.' : all.length ? 'A VPN gateway exists but is not inside ops-vpc; drop it onto the VPC to attach it.' : 'Add a VPN Gateway (VGW or Transit Gateway) inside ops-vpc.'],
    [!!g && linked(g, cgw, edges), 'The VPN gateway is connected to onprem-branch-gw.'],
    [!!g && cfg(g).vpnConnected === true, 'The Site-to-Site VPN connection is active.'],
    [!!g && cfg(g).ipsecEncrypted === true, 'The tunnels use IPsec encryption.'],
  ]);
}

export function checkNoPublicSshAndSsmEnabled({ nodes, edges }: Challenge08Context): ChallengeCheck {
  const label = 'No SSH open to the world; telemetry nodes are managed by SSM through a VPC endpoint.';
  const byIds = indexNodes(nodes);
  const exposed = nodes.filter((n) => cfg(n).sshPort22OpenToWorld === true);
  const telemetry = TELEMETRY.map((id) => byId(nodes, id));
  const endpoints = nodes.filter(
    (n) => n.data.serviceType === 'vpce' && String(cfg(n).endpointType ?? '').startsWith('Interface') && endpointService(n) === 'ssm' && vpcOf(n, byIds)?.id === CHALLENGE_08_VPC_ID
  );
  const ep = endpoints.find((e) => telemetry.every((t) => linked(e, t, edges)));
  return result('ssm-no-public-ssh', label, [
    [exposed.length === 0, exposed.length ? `Port 22 is open to 0.0.0.0/0 on: ${exposed.map((n) => n.id).join(', ')}.` : 'No instance exposes SSH to the world.'],
    [telemetry.every(Boolean), 'Both telemetry nodes are present.'],
    [telemetry.every((t) => !!t && cfg(t).ssmAgentManaged === true), 'Both telemetry nodes are managed by Systems Manager.'],
    [telemetry.every((t) => !!t && cfg(t).publicIp !== true), 'Telemetry nodes have no public IP.'],
    [endpoints.length > 0, endpoints.length ? 'An SSM Interface VPC endpoint exists in ops-vpc.' : 'Add an Interface (PrivateLink) VPC endpoint for ssm inside ops-vpc.'],
    [!!ep, ep ? 'The SSM endpoint is connected to both telemetry nodes.' : 'Connect the SSM endpoint to both telemetry nodes.'],
  ]);
}

export function checkCloudWatchMonitoringAndAlarms({ nodes, edges }: Challenge08Context): ChallengeCheck {
  const label = 'CloudWatch alarms and log aggregation are on and connected to both telemetry nodes.';
  const telemetry = TELEMETRY.map((id) => byId(nodes, id));
  const watches = byType(nodes, 'cloudwatch');
  const good = watches.find((w) => cfg(w).alarmsEnabled === true && cfg(w).logAggregationEnabled === true && telemetry.every((t) => linked(w, t, edges)));
  const w = good ?? watches[0];
  return result('cloudwatch-monitoring', label, [
    [watches.length > 0, watches.length ? 'A CloudWatch node exists.' : 'Add Amazon CloudWatch.'],
    [!!w && cfg(w).alarmsEnabled === true, 'Alarms are enabled.'],
    [!!w && cfg(w).logAggregationEnabled === true, 'Log aggregation is enabled.'],
    [!!w && telemetry.every((t) => linked(w, t, edges)), 'CloudWatch is connected to both telemetry nodes.'],
    [telemetry.every((t) => !!t && cfg(t).cloudWatchMonitoring === true), 'Both telemetry nodes have CloudWatch monitoring enabled.'],
  ]);
}

export function checkHybridRoutingIntegrity(ctx: Challenge08Context): ChallengeCheck {
  const { nodes, edges } = ctx;
  const label = 'Hybrid CIDRs 10.80.0.0/16 and 172.16.0.0/16 are routed through the VPN gateway with nothing dangling.';
  const vpc = byId(nodes, CHALLENGE_08_VPC_ID);
  const cgw = byId(nodes, CHALLENGE_08_CGW_ID);
  const onPrem = String(cfg(cgw).onPremCidr ?? '').trim();
  const vpcCidr = String(cfg(vpc).cidr ?? '').trim();
  const gateway = connectedGateway(ctx);
  const overlap = !!onPrem && !!vpcCidr && cidrsOverlap(onPrem, vpcCidr);

  const routed = (subnetId: string) => {
    const subnet = byId(nodes, subnetId);
    if (!subnet || !gateway) return false;
    if (cfg(gateway).propagateRoutes === true) return true;
    const routes: Array<{ destination?: string; target?: string }> = Array.isArray(cfg(subnet).routeTable) ? cfg(subnet).routeTable : [];
    return routes.some(
      (r) => norm(r.destination) === norm(onPrem) && resolveRouteTarget(String(r.target ?? ''), CHALLENGE_08_VPC_ID, nodes).gateway?.id === gateway.id
    );
  };
  const orphans = [...byType(nodes, 'vpn-gateway'), ...byType(nodes, 'customer-gateway')].filter(
    (n) => !edges.some((e) => e.source === n.id || e.target === n.id)
  );
  return result('hybrid-routing', label, [
    [!!gateway, gateway ? `${gateway.id} is an active, encrypted VPN gateway on ops-vpc.` : 'Complete the Site-to-Site VPN first (gateway attached, connected, IPsec on).'],
    [!overlap, overlap ? `On-premises CIDR ${onPrem} overlaps the VPC CIDR ${vpcCidr}; a VPN cannot route overlapping ranges.` : 'The on-premises and VPC CIDRs do not overlap.'],
    ...PRIVATE_SUBNETS.map((id): [boolean, string] => [routed(id), routed(id) ? `${id} can reach ${onPrem || '172.16.0.0/16'} via the VPN gateway.` : `${id} has no ${onPrem || '172.16.0.0/16'} route to the VPN gateway (add a route or enable propagation).`]),
    [orphans.length === 0, orphans.length ? `Disconnected gateway components: ${orphans.map((n) => n.id).join(', ')}.` : 'No dangling gateway components.'],
  ]);
}

export function evaluateChallenge08(nodes: AppNode[], edges: AppEdge[]): ChallengeEvaluation {
  const ctx = { nodes, edges };
  const checks = [checkSiteToSiteVpn(ctx), checkNoPublicSshAndSsmEnabled(ctx), checkCloudWatchMonitoringAndAlarms(ctx), checkHybridRoutingIntegrity(ctx)];
  const n = checks.filter((c) => c.passed).length;
  return { passed: n === checks.length, score: Math.round((n / checks.length) * 100), checks };
}

export function summarizeOps(nodes: AppNode[], edges: AppEdge[]) {
  const telemetry = TELEMETRY.map((id) => byId(nodes, id));
  const cw = byType(nodes, 'cloudwatch').find((w) => cfg(w).alarmsEnabled === true && cfg(w).logAggregationEnabled === true);
  return {
    vpn: connectedGateway({ nodes, edges }) ? 'IPsec VPN up' : 'None',
    sshExposed: nodes.filter((n) => cfg(n).sshPort22OpenToWorld === true).length,
    publicInstances: nodes.filter((n) => n.data.serviceType === 'ec2' && cfg(n).publicIp === true).length,
    ssm: telemetry.filter((t) => !!t && cfg(t).ssmAgentManaged === true).length,
    monitored: telemetry.filter((t) => !!t && cfg(t).cloudWatchMonitoring === true).length,
    observability: cw ? 'Alarms + logs' : 'None',
  };
}
