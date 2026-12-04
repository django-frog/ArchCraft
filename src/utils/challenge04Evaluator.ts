import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import { CHALLENGE_04_VPC_ID } from '../data/challenge04';
import { analyzeNatTraffic, hasTrafficProfile } from './natTraffic';
import {
  ancestors,
  cfg,
  defaultRoute,
  endpointService,
  indexNodes,
  isGatewayEndpoint,
  nearestSubnet,
  routeTableId,
  routeTablesIn,
  strList,
  subnetAzs,
  vpcOf,
} from './vpcGraph';

/**
 * Deterministic, pure evaluator for SAA-C03 Challenge 04 (NAT / VPC endpoint cost).
 * Reads graph structure and resource config only; no coordinates, time or UI state.
 */

export interface Challenge04Context {
  nodes: AppNode[];
  edges: AppEdge[];
}

const SERVICES = {
  s3: { name: 'S3', id: 's3-gateway-endpoint' },
  dynamodb: { name: 'DynamoDB', id: 'ddb-gateway-endpoint' },
} as const;
type Service = keyof typeof SERVICES;

function result(id: string, label: string, findings: Array<[boolean, string]>): ChallengeCheck {
  return { id, label, passed: findings.every(([ok]) => ok), detail: findings.map(([ok, text]) => `${ok ? '✅' : '❌'} ${text}`).join(' ') };
}

const noVpc = (id: string, label: string) =>
  result(id, label, [[false, `${CHALLENGE_04_VPC_ID} is missing. Do not delete the VPC; use Reset Challenge to restore it.`]]);

interface Model {
  nodes: AppNode[];
  byId: Map<string, AppNode>;
  vpc: AppNode | undefined;
  /** Subnets in the VPC with no 0.0.0.0/0 → IGW route. */
  privateSubnets: AppNode[];
  /** Subnets that host a workload with a traffic profile. */
  workloadSubnets: AppNode[];
  workloads: AppNode[];
}

function buildModel(nodes: AppNode[]): Model {
  const byId = indexNodes(nodes);
  const vpc = nodes.find((n) => n.id === CHALLENGE_04_VPC_ID && n.data.serviceType === 'vpc');
  const inVpc = (n: AppNode) => !!vpc && vpcOf(n, byId)?.id === vpc.id;
  const privateSubnets = nodes.filter(
    (n) => n.data.serviceType === 'subnet' && inVpc(n) && defaultRoute(n, nodes)?.kind !== 'igw'
  );
  const privateIds = new Set(privateSubnets.map((s) => s.id));
  const workloads = nodes.filter((n) => hasTrafficProfile(n) && inVpc(n) && privateIds.has(nearestSubnet(n, byId)?.id ?? ''));
  const workloadSubnets = [...new Set(workloads.map((w) => nearestSubnet(w, byId)!))];
  return { nodes, byId, vpc, privateSubnets, workloadSubnets, workloads };
}

const privateTables = (model: Model) => {
  const ids = new Set(model.privateSubnets.map(routeTableId));
  return routeTablesIn(CHALLENGE_04_VPC_ID, model.nodes).filter((t) => ids.has(t.id));
};

// -------------------------------------------------------- 1 + 2: gateway endpoints

function checkGatewayEndpoint(service: Service, { nodes }: Challenge04Context): ChallengeCheck {
  const { name, id } = SERVICES[service];
  const label = `${name} Gateway VPC Endpoint configured on ${CHALLENGE_04_VPC_ID} and associated with priv-rt-1a and priv-rt-1b.`;
  const model = buildModel(nodes);
  if (!model.vpc) return noVpc(id, label);

  const tables = privateTables(model);
  const endpoints = nodes.filter(
    (n) => n.data.serviceType === 'vpce' && endpointService(n) === service && vpcOf(n, model.byId)?.id === model.vpc!.id
  );
  if (endpoints.length === 0) {
    return result(id, label, [[false, `No ${name} VPC endpoint exists in ${CHALLENGE_04_VPC_ID}. Add a VPC Endpoint and set Target Service to ${service}.`]]);
  }

  const gateways = endpoints.filter(isGatewayEndpoint);
  if (gateways.length === 0) {
    return result(id, label, [
      [false, `The ${name} endpoint is an Interface (PrivateLink) endpoint; it bills per AZ-hour and per GB. Use a Gateway endpoint, which is free.`],
    ]);
  }

  const scored = gateways.map((ep) => {
    const associated = new Set(strList(cfg(ep).associatedRouteTableIds));
    return { ep, missing: tables.filter((t) => !associated.has(t.id)) };
  });
  const best = scored.find((s) => s.missing.length === 0 && tables.length > 0) ?? scored[0];
  const findings: Array<[boolean, string]> = [[true, `${name} Gateway endpoint "${best.ep.data.label}" exists in ${CHALLENGE_04_VPC_ID}.`]];
  if (tables.length === 0) findings.push([false, `${CHALLENGE_04_VPC_ID} has no private route tables to associate.`]);
  else if (best.missing.length) {
    findings.push([false, `Not associated with route table(s): ${best.missing.map((t) => t.label).join(', ')}. Subnets using them keep sending ${name} traffic to the NAT Gateway.`]);
  } else {
    findings.push([true, `Associated with ${tables.map((t) => t.label).join(' and ')}.`]);
  }
  return result(id, label, findings);
}

export const checkS3GatewayEndpoint = (ctx: Challenge04Context) => checkGatewayEndpoint('s3', ctx);
export const checkDynamoDbGatewayEndpoint = (ctx: Challenge04Context) => checkGatewayEndpoint('dynamodb', ctx);

// ------------------------------------------------------------ 3: bypass the NAT

export function checkS3AndDdbBypassNat({ nodes }: Challenge04Context): ChallengeCheck {
  const id = 'bypass-nat';
  const label = 'S3 and DynamoDB traffic routed through Gateway VPC Endpoints rather than the NAT Gateway.';
  const model = buildModel(nodes);
  if (!model.vpc) return noVpc(id, label);
  if (model.workloads.length === 0) {
    return result(id, label, [[false, 'No private workload with an S3/DynamoDB traffic profile was found. Keep the worker nodes inside the private subnets.']]);
  }

  const endpoints = nodes.filter((n) => isGatewayEndpoint(n) && vpcOf(n, model.byId)?.id === model.vpc!.id);
  const findings: Array<[boolean, string]> = [];
  for (const worker of model.workloads) {
    const subnet = nearestSubnet(worker, model.byId)!;
    const rt = routeTableId(subnet);
    for (const [service, key] of [['s3', 's3TransferGb'], ['dynamodb', 'ddbTransferGb']] as const) {
      if (!(Number(cfg(worker)[key]) > 0)) continue;
      const covered = endpoints.some((ep) => endpointService(ep) === service && strList(cfg(ep).associatedRouteTableIds).includes(rt));
      findings.push([
        covered,
        covered
          ? `${worker.data.label} reaches ${SERVICES[service].name} through a Gateway endpoint.`
          : `${worker.data.label} still sends ${SERVICES[service].name} traffic over the NAT Gateway (no Gateway endpoint on ${subnet.data.label}'s route table).`,
      ]);
    }
  }

  // Internet-bound egress must keep working.
  for (const subnet of model.workloadSubnets) {
    const route = defaultRoute(subnet, nodes);
    const ok = route?.kind === 'nat';
    findings.push([ok, ok ? `${subnet.data.label} keeps 0.0.0.0/0 → NAT for internet egress.` : `${subnet.data.label} lost its 0.0.0.0/0 → NAT route; legitimate internet egress is broken.`]);
  }

  if (findings.every(([ok]) => ok)) {
    const residual = [...analyzeNatTraffic(nodes).values()].reduce((sum, t) => sum + t.processedGb, 0);
    findings.push([true, `NAT now processes only ${Math.round(residual).toLocaleString('en-US')} GB/mo of internet traffic.`]);
  }
  return result(id, label, findings);
}

// -------------------------------------------------------- 4: AZ alignment or ack

export function checkAzNatAlignmentOrExplicitChoice({ nodes }: Challenge04Context): ChallengeCheck {
  const id = 'az-nat-alignment';
  const label = 'AZ NAT routing aligned per AZ (or single-AZ NAT cost/HA trade-off explicitly acknowledged).';
  const model = buildModel(nodes);
  if (!model.vpc) return noVpc(id, label);
  if (model.privateSubnets.length === 0) return result(id, label, [[false, 'No private subnets found in the VPC.']]);

  const natNodes = nodes.filter((n) => n.data.serviceType === 'nat-gateway' && vpcOf(n, model.byId)?.id === model.vpc!.id);
  const natAz = (nat: AppNode) => {
    const subnet = ancestors(nat, model.byId).find((p) => p.data.serviceType === 'subnet');
    return { subnet, azs: subnetAzs(subnet), az: subnetAzs(subnet).join('+'), isPublic: !!subnet && defaultRoute(subnet, nodes)?.kind === 'igw' };
  };

  const findings: Array<[boolean, string]> = [];
  let connected = true;
  let aligned = true;
  const misaligned: number[] = [];
  for (const subnet of model.privateSubnets) {
    const route = defaultRoute(subnet, nodes);
    const nat = route?.kind === 'nat' ? route.nat : undefined;
    if (!nat) {
      connected = false;
      findings.push([false, route?.kind === 'nat' ? `${subnet.data.label} routes to a generic NAT target; pick a specific NAT Gateway now that there are several.` : `${subnet.data.label} has no 0.0.0.0/0 → NAT route.`]);
      continue;
    }
    const placed = natAz(nat);
    if (!placed.isPublic) {
      connected = false;
      findings.push([false, `${nat.data.label} must sit in a public subnet (a subnet with a 0.0.0.0/0 → IGW route).`]);
      continue;
    }
    const same = subnetAzs(subnet).every((a) => placed.azs.includes(a));
    if (!same) {
      aligned = false;
      misaligned.push(findings.length);
    }
    findings.push([same, same ? `${subnet.data.label} → ${nat.data.label} (same AZ ${placed.az}).` : `${subnet.data.label} (${subnetAzs(subnet).join('+')}) routes to ${nat.data.label} in ${placed.az}: cross-AZ transfer charges plus a shared failure domain.`]);
  }

  const acknowledged = natNodes.some((n) => cfg(n).acknowledgeSingleAzNatTradeoff === true);
  if (!aligned) {
    if (connected && acknowledged) {
      // The cross-AZ hops stay, but the learner has explicitly accepted the trade-off.
      for (const index of misaligned) findings[index][0] = true;
      findings.push([true, 'Single-AZ NAT trade-off acknowledged on the NAT Gateway (cost saved, but a us-east-1a failure cuts outbound access for both AZs).']);
    } else if (connected) {
      findings.push([false, 'Either add a NAT Gateway per AZ and repoint each private route table, or tick "Acknowledge single-AZ NAT cost/HA trade-off" on the NAT Gateway.']);
    }
  }
  return result(id, label, findings);
}

export const CHALLENGE_04_CHECKS = [
  checkS3GatewayEndpoint,
  checkDynamoDbGatewayEndpoint,
  checkS3AndDdbBypassNat,
  checkAzNatAlignmentOrExplicitChoice,
] as const;

export function evaluateChallenge04(nodes: AppNode[], edges: AppEdge[]): ChallengeEvaluation {
  const checks = CHALLENGE_04_CHECKS.map((check) => check({ nodes, edges }));
  const passedCount = checks.filter((c) => c.passed).length;
  return { passed: passedCount === checks.length, score: Math.round((passedCount / checks.length) * 100), checks };
}
