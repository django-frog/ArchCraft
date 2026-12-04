import type { AppNode } from '../store/useArchStore';

/** Shared, pure helpers for reasoning about the VPC container hierarchy, route tables and gateways. */

export type Config = Record<string, any>;

export const cfg = (node: AppNode | undefined): Config => (node?.data.config as Config | undefined) ?? {};
/** Availability Zones a subnet covers: one normally, several for a multi-AZ subnet. */
export function subnetAzs(subnet: AppNode | undefined): string[] {
  const c = cfg(subnet);
  const list = c.multiAz === true && Array.isArray(c.azs) ? c.azs : [c.az];
  return [...new Set(list.map((a: unknown) => String(a ?? '').trim()).filter(Boolean))].sort();
}

export const norm = (value: unknown): string => String(value ?? '').trim().toLowerCase();
export const strList = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((v) => String(v).trim()).filter(Boolean) : [];

export const indexNodes = (nodes: AppNode[]): Map<string, AppNode> => new Map(nodes.map((n) => [n.id, n]));

export function ancestors(node: AppNode, byId: Map<string, AppNode>): AppNode[] {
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

export const nearestSubnet = (node: AppNode, byId: Map<string, AppNode>): AppNode | undefined =>
  node.data.serviceType === 'subnet' ? node : ancestors(node, byId).find((p) => p.data.serviceType === 'subnet');

export const vpcOf = (node: AppNode, byId: Map<string, AppNode>): AppNode | undefined =>
  node.data.serviceType === 'vpc' ? node : ancestors(node, byId).find((p) => p.data.serviceType === 'vpc');

/**
 * Route tables are embedded in subnets. Subnets that share a `routeTableId`
 * share a table; otherwise each subnet has its own, identified by the subnet id.
 */
export const routeTableId = (subnet: AppNode): string => String(cfg(subnet).routeTableId || subnet.id);

export interface RouteTableInfo {
  id: string;
  label: string;
  subnets: AppNode[];
}

export function routeTablesIn(vpcId: string, nodes: AppNode[]): RouteTableInfo[] {
  const byId = indexNodes(nodes);
  const tables = new Map<string, RouteTableInfo>();
  for (const node of nodes) {
    if (node.data.serviceType !== 'subnet' || vpcOf(node, byId)?.id !== vpcId) continue;
    const id = routeTableId(node);
    const existing = tables.get(id);
    if (existing) existing.subnets.push(node);
    else tables.set(id, { id, label: String(cfg(node).routeTableName || `${node.data.label} route table`), subnets: [node] });
  }
  return [...tables.values()];
}

export type RouteKind = 'igw' | 'nat' | 'vpn' | 'local' | 'other';
export interface ResolvedRoute {
  kind: RouteKind;
  /** The concrete NAT Gateway node, when the target names (or unambiguously implies) one. */
  nat?: AppNode;
  /** The VPN gateway node, when the target names one. */
  gateway?: AppNode;
}

export function resolveRouteTarget(target: string, vpcId: string | undefined, nodes: AppNode[]): ResolvedRoute {
  const byId = indexNodes(nodes);
  const value = norm(target);
  const named = byId.get(target.trim());
  if (named?.data.serviceType === 'igw') return { kind: 'igw' };
  if (named?.data.serviceType === 'nat-gateway') return { kind: 'nat', nat: named };
  if (named?.data.serviceType === 'vpn-gateway') return { kind: 'vpn', gateway: named };
  if (value === 'igw' || value.startsWith('igw-')) return { kind: 'igw' };
  if (value === 'local') return { kind: 'local' };
  if (value === 'nat-gw' || value.startsWith('nat-')) {
    // A generic NAT target is only unambiguous when the VPC has exactly one.
    const nats = nodes.filter((n) => n.data.serviceType === 'nat-gateway' && (!vpcId || vpcOf(n, byId)?.id === vpcId));
    return { kind: 'nat', nat: nats.length === 1 ? nats[0] : undefined };
  }
  return { kind: 'other' };
}

/** What the subnet's 0.0.0.0/0 route points at (an IGW route always wins), or null if it has none. */
export function defaultRoute(subnet: AppNode, nodes: AppNode[]): ResolvedRoute | null {
  const vpcId = vpcOf(subnet, indexNodes(nodes))?.id;
  const routes: Config[] = Array.isArray(cfg(subnet).routeTable) ? cfg(subnet).routeTable : [];
  const resolved = routes
    .filter((r) => String(r?.destination ?? '').trim() === '0.0.0.0/0')
    .map((r) => resolveRouteTarget(String(r?.target ?? ''), vpcId, nodes));
  return resolved.find((r) => r.kind === 'igw') ?? resolved[0] ?? null;
}

export const isGatewayEndpoint = (node: AppNode): boolean =>
  node.data.serviceType === 'vpce' && String(cfg(node).endpointType ?? '').startsWith('Gateway');

export const endpointService = (node: AppNode): string => norm(cfg(node).targetService ?? cfg(node).service);
