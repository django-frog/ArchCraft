import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeCheck } from '../data/challenges';
import { indexNodes } from './vpcGraph';

/** Small shared helpers for the daily-challenge evaluators. */

export function checkResult(id: string, label: string, findings: Array<[boolean, string]>): ChallengeCheck {
  return { id, label, passed: findings.every(([ok]) => ok), detail: findings.map(([ok, t]) => `${ok ? '✅' : '❌'} ${t}`).join(' ') };
}

export class GraphModel {
  nodes: AppNode[];
  edges: AppEdge[];
  byId: Map<string, AppNode>;
  constructor(nodes: AppNode[], edges: AppEdge[]) {
    this.nodes = nodes;
    this.edges = edges;
    this.byId = indexNodes(nodes);
  }
  get(id: string | undefined | null): AppNode | undefined { return id ? this.byId.get(id) : undefined; }
  ofType(type: string): AppNode[] { return this.nodes.filter((n) => n.data.serviceType === type); }
  /** Nodes connected to `id` in either direction. */
  neighbours(id: string, type?: string): AppNode[] {
    return this.edges
      .filter((e) => e.source === id || e.target === id)
      .map((e) => this.byId.get(e.source === id ? e.target : e.source))
      .filter((n): n is AppNode => !!n && (!type || n.data.serviceType === type));
  }
  /** Nodes that `id` points to. */
  targets(id: string, type?: string): AppNode[] {
    return this.edges.filter((e) => e.source === id).map((e) => this.byId.get(e.target)).filter((n): n is AppNode => !!n && (!type || n.data.serviceType === type));
  }
  linked(a: string, b: string): boolean { return this.edges.some((e) => (e.source === a && e.target === b) || (e.source === b && e.target === a)); }
}
