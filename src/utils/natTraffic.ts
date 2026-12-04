import type { AppNode } from '../store/useArchStore';
import type { CostEstimate, RegionRates } from '../types/architecture';
import { AWS_CATALOG } from '../data/awsCatalog';
import { getRegionRates } from '../data/pricingData';
import {
  ancestors,
  cfg,
  defaultRoute,
  endpointService,
  indexNodes,
  isGatewayEndpoint,
  nearestSubnet,
  routeTableId,
  strList,
  subnetAzs,
  vpcOf,
} from './vpcGraph';

/** AWS bills $0.01/GB in each direction between AZs, so a cross-AZ NAT hop costs $0.02/GB. */
export const CROSS_AZ_USD_PER_GB = 0.02;

export interface NatTraffic {
  /** GB/month the NAT Gateway actually processes for the workloads routed through it. */
  processedGb: number;
  /** Subset of `processedGb` that crossed an AZ boundary to reach this NAT Gateway. */
  crossAzGb: number;
  /** GB/month of S3 + DynamoDB traffic that bypasses NAT through a Gateway endpoint. */
  offloadedGb: number;
}

const num = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

/** Workloads declare a monthly traffic profile (S3 / DynamoDB / internet GB) in their config. */
export const hasTrafficProfile = (node: AppNode): boolean =>
  node.data.serviceType === 'ec2' &&
  ['s3TransferGb', 'ddbTransferGb', 'internetGb'].some((key) => cfg(node)[key] !== undefined);

/**
 * Walks every workload to decide which of its traffic uses a Gateway VPC
 * endpoint (free, via the route table) and which falls through to the NAT
 * Gateway its subnet's default route points at.
 */
export function analyzeNatTraffic(nodes: AppNode[]): Map<string, NatTraffic> {
  const byId = indexNodes(nodes);
  const result = new Map<string, NatTraffic>();
  const endpoints = nodes.filter(isGatewayEndpoint);

  for (const workload of nodes.filter(hasTrafficProfile)) {
    const subnet = nearestSubnet(workload, byId);
    const vpc = vpcOf(workload, byId);
    if (!subnet || !vpc) continue;
    const nat = defaultRoute(subnet, nodes)?.nat;
    if (!nat) continue;

    const rtId = routeTableId(subnet);
    const covered = (service: string) =>
      endpoints.some(
        (ep) =>
          endpointService(ep) === service &&
          vpcOf(ep, byId)?.id === vpc.id &&
          strList(cfg(ep).associatedRouteTableIds).includes(rtId)
      );

    const s3 = num(cfg(workload).s3TransferGb);
    const ddb = num(cfg(workload).ddbTransferGb);
    const viaNat = num(cfg(workload).internetGb) + (covered('s3') ? 0 : s3) + (covered('dynamodb') ? 0 : ddb);
    const offloaded = (covered('s3') ? s3 : 0) + (covered('dynamodb') ? ddb : 0);

    const natSubnet = ancestors(nat, byId).find((p) => p.data.serviceType === 'subnet');
    const natAzs = subnetAzs(natSubnet);
    const crossAz = !!natSubnet && !subnetAzs(subnet).every((az) => natAzs.includes(az));

    const entry = result.get(nat.id) ?? { processedGb: 0, crossAzGb: 0, offloadedGb: 0 };
    entry.processedGb += viaNat;
    entry.crossAzGb += crossAz ? viaNat : 0;
    entry.offloadedGb += offloaded;
    result.set(nat.id, entry);
  }
  return result;
}

/**
 * Monthly cost of a node in the context of the whole graph. NAT Gateways that
 * opt in (`deriveTrafficFromWorkloads`) are billed for the traffic actually
 * routed through them, plus cross-AZ transfer; everything else uses the
 * catalog's per-node calculation.
 */
export function getNodeCostEstimate(node: AppNode, nodes: AppNode[], rates: RegionRates): CostEstimate {
  const base = AWS_CATALOG[node.data.serviceType].calculateMonthlyCost(node.data.config, rates);
  if (node.data.serviceType !== 'nat-gateway' || cfg(node).deriveTrafficFromWorkloads !== true) return base;

  const traffic = analyzeNatTraffic(nodes).get(node.id) ?? { processedGb: 0, crossAzGb: 0, offloadedGb: 0 };
  const derived = AWS_CATALOG['nat-gateway'].calculateMonthlyCost({ ...node.data.config, dataProcessedGb: traffic.processedGb }, rates);
  const lineItems = [...derived.lineItems];
  if (traffic.crossAzGb > 0) {
    lineItems.push({
      label: `Cross-AZ transfer to this NAT (${Math.round(traffic.crossAzGb).toLocaleString('en-US')} GB × $0.01/GB each direction)`,
      amount: traffic.crossAzGb * CROSS_AZ_USD_PER_GB,
    });
  }
  return { lineItems, monthly: lineItems.reduce((sum, item) => sum + item.amount, 0) };
}

/** Store-selector friendly: the node's graph-aware monthly cost, or null when the id is gone. */
export function selectNodeMonthlyCost(
  state: { nodes: AppNode[]; region: string; prices: Parameters<typeof getRegionRates>[1] },
  nodeId: string
): number | null {
  const node = state.nodes.find((n) => n.id === nodeId);
  if (!node) return null;
  return getNodeCostEstimate(node, state.nodes, getRegionRates(state.region, state.prices)).monthly;
}
