import type { AppEdge, AppNode } from '../store/useArchStore';

/** Internal, app-owned clipboard. Never persisted, never touches the OS clipboard. */
export interface ClipboardSnapshot {
  nodes: AppNode[];
  edges: AppEdge[];
}

interface Point {
  x: number;
  y: number;
}

/**
 * The store mirrors the first React Flow selection in `selectedNodeId` /
 * `selectedEdgeId`. Some actions (add node, advisor jump) set only those IDs,
 * so bulk operations must honour both sources of truth.
 */
export interface SelectionRefs {
  nodeId?: string | null;
  edgeId?: string | null;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Flow-coordinate position, walking up the nested parent chain. */
function absolutePosition(node: AppNode, byId: Map<string, AppNode>): Point {
  let x = node.position.x;
  let y = node.position.y;
  let parentId = node.parentId;
  const visited = new Set<string>([node.id]);

  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = byId.get(parentId);
    if (!parent) break;
    x += parent.position.x;
    y += parent.position.y;
    parentId = parent.parentId;
  }

  return { x, y };
}

function depthInSet(node: AppNode, byId: Map<string, AppNode>, ids: Set<string>): number {
  let depth = 0;
  let parentId = node.parentId;
  const visited = new Set<string>([node.id]);

  while (parentId && ids.has(parentId) && !visited.has(parentId)) {
    visited.add(parentId);
    depth += 1;
    parentId = byId.get(parentId)?.parentId;
  }

  return depth;
}

/**
 * React Flow resolves parent lookup from node order. Parents must come first
 * so freshly pasted containers exist before their children are registered.
 */
function parentsFirst(nodes: AppNode[], byId: Map<string, AppNode>, ids: Set<string>): AppNode[] {
  return [...nodes].sort((a, b) => depthInSet(a, byId, ids) - depthInSet(b, byId, ids));
}

/**
 * Copy the selected nodes plus every connection whose endpoints are selected.
 * Transient React Flow flags are stripped so a pasted node never inherits a
 * selection/drag state from the source element.
 */
export function createSnapshot(
  nodes: AppNode[],
  edges: AppEdge[],
  refs: SelectionRefs = {}
): ClipboardSnapshot {
  const selectedIds = new Set(nodes.filter((node) => node.selected).map((node) => node.id));
  if (refs.nodeId && nodes.some((node) => node.id === refs.nodeId)) {
    selectedIds.add(refs.nodeId);
  }

  const selectedEdgeIds = new Set(
    edges.filter((edge) => edge.selected || edge.id === refs.edgeId).map((edge) => edge.id)
  );
  // A copied connection is useless without its endpoints: bring them along.
  for (const edge of edges) {
    if (!selectedEdgeIds.has(edge.id)) continue;
    selectedIds.add(edge.source);
    selectedIds.add(edge.target);
  }

  const copiedNodes = nodes.filter((node) => selectedIds.has(node.id)).map((node) => {
    const clone: AppNode = { ...node };
    delete clone.selected;
    delete clone.dragging;
    return clone;
  });

  const copiedEdges = edges
    .filter((edge) => selectedIds.has(edge.source) && selectedIds.has(edge.target))
    .map((edge) => {
      const clone: AppEdge = { ...edge };
      delete clone.selected;
      return clone;
    });

  return { nodes: copiedNodes, edges: copiedEdges };
}

export interface InsertResult {
  nodes: AppNode[];
  edges: AppEdge[];
  selectedNodeId: string | null;
  count: number;
}

/**
 * Paste a snapshot with fresh IDs. Nested parent links that stay inside the
 * snapshot are preserved; a child whose parent was not copied is flattened to
 * its absolute position. The offset is applied once per top-level pasted node
 * so children do not drift away from their new parent.
 */
export function insertSnapshot(
  snapshot: ClipboardSnapshot,
  nodes: AppNode[],
  edges: AppEdge[],
  offset: Point = { x: 32, y: 32 }
): InsertResult {
  if (!snapshot.nodes.length && !snapshot.edges.length) {
    return { nodes, edges, selectedNodeId: null, count: 0 };
  }

  const originalById = new Map(nodes.map((node) => [node.id, node]));
  const snapshotById = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const copiedIds = new Set(snapshot.nodes.map((node) => node.id));
  const ordered = parentsFirst(snapshot.nodes, snapshotById, copiedIds);

  const idMap = new Map<string, string>();
  for (const node of ordered) {
    idMap.set(node.id, makeId(node.data.serviceType));
  }

  const pastedNodes: AppNode[] = ordered.map((node) => {
    const parentInSnapshot = Boolean(node.parentId && copiedIds.has(node.parentId));
    const position = parentInSnapshot
      ? node.position
      : absolutePosition(node, originalById);

    const clone: AppNode = {
      ...node,
      id: idMap.get(node.id)!,
      parentId: parentInSnapshot ? idMap.get(node.parentId!) : undefined,
      extent: parentInSnapshot ? node.extent : undefined,
      position: parentInSnapshot
        ? position
        : { x: position.x + offset.x, y: position.y + offset.y },
      selected: true,
    };
    delete clone.dragging;
    return clone;
  });

  const pastedEdges: AppEdge[] = snapshot.edges
    .filter((edge) => idMap.has(edge.source) && idMap.has(edge.target))
    .map((edge) => ({
      ...edge,
      id: makeId('edge'),
      source: idMap.get(edge.source)!,
      target: idMap.get(edge.target)!,
      selected: false,
    }));

  return {
    nodes: [
      ...nodes.map((node) => (node.selected ? { ...node, selected: false } : node)),
      ...pastedNodes,
    ],
    edges: [
      ...edges.map((edge) => (edge.selected ? { ...edge, selected: false } : edge)),
      ...pastedEdges,
    ],
    selectedNodeId: pastedNodes[0]?.id ?? null,
    count: pastedNodes.length + pastedEdges.length,
  };
}

export interface RemovalResult {
  nodes: AppNode[];
  edges: AppEdge[];
  count: number;
}

/**
 * Delete every selected node (including descendants, so no parentId is left
 * dangling) and every selected edge, plus edges attached to removed nodes.
 */
export function removeSelectedElements(
  nodes: AppNode[],
  edges: AppEdge[],
  refs: SelectionRefs = {}
): RemovalResult {
  const children = new Map<string, string[]>();
  for (const node of nodes) {
    if (!node.parentId) continue;
    children.set(node.parentId, [...(children.get(node.parentId) ?? []), node.id]);
  }

  const removedIds = new Set<string>();
  const collect = (id: string) => {
    if (removedIds.has(id)) return;
    removedIds.add(id);
    for (const childId of children.get(id) ?? []) collect(childId);
  };

  for (const node of nodes) {
    if (node.selected || node.id === refs.nodeId) collect(node.id);
  }

  const removedEdgeIds = new Set(
    edges.filter((edge) => edge.selected || edge.id === refs.edgeId).map((edge) => edge.id)
  );
  const nextNodes = nodes.filter((node) => !removedIds.has(node.id));
  const nextEdges = edges.filter(
    (edge) =>
      !removedEdgeIds.has(edge.id) &&
      !removedIds.has(edge.source) &&
      !removedIds.has(edge.target)
  );

  return {
    nodes: nextNodes,
    edges: nextEdges,
    count: nodes.length - nextNodes.length + edges.length - nextEdges.length,
  };
}
