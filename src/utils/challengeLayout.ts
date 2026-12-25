import type { AppNode } from '../store/useArchStore';
import { AWS_CATALOG } from '../data/awsCatalog';
import { subnetAzs } from './vpcGraph';

type Size = { width: number; height: number };
type Pos = { x: number; y: number };

export const LAYOUT = {
  VPC_HEADER_INSET: 96,
  VPC_PADDING_X: 40,
  VPC_PADDING_BOTTOM: 40,
  VPC_ATTACHMENT_GAP_X: 24,
  VPC_ATTACHMENT_TOP_GAP: 16, // below VPC header
  VPC_ATTACHMENT_SLOT_MIN_HEIGHT: 132,
  VPC_SUBNET_GAP_X: 32,
  VPC_SUBNET_GAP_Y: 32,

  SUBNET_HEADER_INSET: 124,
  SUBNET_PADDING_X: 24,
  SUBNET_PADDING_BOTTOM: 28,
  SUBNET_CHILD_GAP_X: 20,
  SUBNET_CHILD_GAP_Y: 20,
  SUBNET_MIN_WIDTH: 320,
  SUBNET_MIN_HEIGHT: 240,
  SUBNET_MAX_CONTENT_COLS: 3,

  VPC_MIN_WIDTH: 420,
  VPC_MIN_HEIGHT: 320,

  EXTERNAL_GAP_X: 180, // clearance for edge labels between client and VPC
  EXTERNAL_GAP_Y: 48,
  EXTERNAL_STACK_GAP: 28,
  TOP_LEVEL_GAP_X: 80,

  DEFAULT_SERVICE_W: 196,
  DEFAULT_SERVICE_H: 118,
} as const;

function finite(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function cloneNode(node: AppNode): AppNode {
  const cloned: AppNode = {
    ...node,
    position: { ...node.position },
    ...(node.style ? { style: { ...node.style } } : {}),
    data: { ...node.data, config: { ...((node.data.config as Record<string, unknown>) || {}) } },
  };
  // Container dimensions are recomputed by the layout; stale DOM measurements
  // from a previous pass must not override the newly computed size.
  if (AWS_CATALOG[node.data.serviceType]?.isContainer) {
    delete cloned.measured;
  }
  return cloned;
}

export function getNodeSize(node: AppNode): Size {
  const isContainer = !!AWS_CATALOG[node.data.serviceType]?.isContainer;
  const fallbackW = node.data.serviceType === 'vpc' ? 900 : node.data.serviceType === 'subnet' ? 360 : LAYOUT.DEFAULT_SERVICE_W;
  const fallbackH = node.data.serviceType === 'vpc' ? 620 : node.data.serviceType === 'subnet' ? 420 : LAYOUT.DEFAULT_SERVICE_H;

  const mw = finite(node.measured?.width);
  const mh = finite(node.measured?.height);
  if (mw !== undefined && mh !== undefined && mw > 0 && mh > 0) return { width: mw, height: mh };

  const nw = finite((node as AppNode & { width?: number }).width);
  const nh = finite((node as AppNode & { height?: number }).height);
  if (nw !== undefined && nh !== undefined && nw > 0 && nh > 0) return { width: nw, height: nh };

  const sw = finite(node.style?.width);
  const sh = finite(node.style?.height);
  if (sw !== undefined && sh !== undefined && sw > 0 && sh > 0) return { width: sw, height: sh };

  return { width: isContainer ? fallbackW : LAYOUT.DEFAULT_SERVICE_W, height: isContainer ? fallbackH : LAYOUT.DEFAULT_SERVICE_H };
}

export function absPosition(node: AppNode, byId: Map<string, AppNode>): Pos {
  let x = node.position.x;
  let y = node.position.y;
  let parentId = node.parentId;
  const seen = new Set<string>([node.id]);
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = byId.get(parentId);
    if (!parent) break;
    x += parent.position.x;
    y += parent.position.y;
    parentId = parent.parentId;
  }
  return { x, y };
}

export function toLocalPosition(abs: Pos, parentAbs: Pos): Pos {
  return { x: abs.x - parentAbs.x, y: abs.y - parentAbs.y };
}

function setContainerSize(node: AppNode, size: Size): AppNode {
  const width = Math.max(1, Math.round(size.width));
  const height = Math.max(1, Math.round(size.height));
  const sized: AppNode = {
    ...node,
    width,
    height,
    style: { ...(node.style ?? {}), width, height },
  };
  delete sized.measured;
  return sized;
}

function sortByCurrentAbsPosition(nodes: AppNode[], byId: Map<string, AppNode>): AppNode[] {
  return [...nodes].sort((a, b) => {
    const aa = absPosition(a, byId);
    const bb = absPosition(b, byId);
    if (aa.y !== bb.y) return aa.y - bb.y;
    if (aa.x !== bb.x) return aa.x - bb.x;
    return a.id.localeCompare(b.id);
  });
}

function getTierRank(subnet: AppNode): number {
  const tier = String(((subnet.data.config as Record<string, unknown> | undefined)?.tier) ?? '').toLowerCase();
  if (tier === 'public') return 0;
  if (tier === 'private') return 1;
  return 2;
}

function getSubnetAzKeys(subnet: AppNode): string[] {
  const azs = subnetAzs(subnet);
  return azs.length > 0 ? azs : ['__unknown__'];
}

function azSpan(subnet: AppNode, columns: string[]): { start: number; span: number } {
  const keys = getSubnetAzKeys(subnet);
  const indices = keys.map((k) => columns.indexOf(k)).filter((i) => i >= 0).sort((a, b) => a - b);
  if (indices.length === 0) return { start: 0, span: 1 };
  const start = indices[0];
  const end = indices[indices.length - 1];
  return { start, span: Math.max(1, end - start + 1) };
}

function layoutChildrenInSubnet(subnet: AppNode, children: AppNode[], byId: Map<string, AppNode>): { subnet: AppNode; children: AppNode[] } {
  const ordered = sortByCurrentAbsPosition(children, byId);
  const sizes = ordered.map((node) => ({ node, size: getNodeSize(node) }));

  const total = sizes.length;
  const cols = total <= 1 ? 1 : Math.min(LAYOUT.SUBNET_MAX_CONTENT_COLS, Math.max(1, Math.ceil(Math.sqrt(total))));
  const rows = Math.max(1, Math.ceil(total / cols));
  const colWidths: number[] = Array.from({ length: cols }, () => 0);
  const rowHeights: number[] = Array.from({ length: rows }, () => 0);

  sizes.forEach((entry, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    colWidths[col] = Math.max(colWidths[col], entry.size.width);
    rowHeights[row] = Math.max(rowHeights[row], entry.size.height);
  });
  for (let i = 0; i < colWidths.length; i++) colWidths[i] = Math.max(colWidths[i], LAYOUT.DEFAULT_SERVICE_W);
  for (let i = 0; i < rowHeights.length; i++) rowHeights[i] = Math.max(rowHeights[i], LAYOUT.DEFAULT_SERVICE_H);

  const contentW = colWidths.reduce((s, w) => s + w, 0) + LAYOUT.SUBNET_CHILD_GAP_X * Math.max(0, cols - 1);
  const contentH = rowHeights.reduce((s, h) => s + h, 0) + LAYOUT.SUBNET_CHILD_GAP_Y * Math.max(0, rows - 1);
  const width = Math.max(LAYOUT.SUBNET_MIN_WIDTH, LAYOUT.SUBNET_PADDING_X * 2 + contentW);
  const height = Math.max(LAYOUT.SUBNET_MIN_HEIGHT, LAYOUT.SUBNET_HEADER_INSET + contentH + LAYOUT.SUBNET_PADDING_BOTTOM);
  const gridLeft = Math.max(LAYOUT.SUBNET_PADDING_X, Math.round((width - contentW) / 2));

  const placed = sizes.map((entry, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = gridLeft + colWidths.slice(0, col).reduce((s, w) => s + w + LAYOUT.SUBNET_CHILD_GAP_X, 0);
    const y = LAYOUT.SUBNET_HEADER_INSET + rowHeights.slice(0, row).reduce((s, h) => s + h + LAYOUT.SUBNET_CHILD_GAP_Y, 0);
    return {
      ...entry.node,
      parentId: subnet.id,
      extent: 'parent' as const,
      position: { x: Math.round(x), y: Math.round(y) },
    };
  });

  return { subnet: setContainerSize(subnet, { width, height }), children: placed };
}

function layoutVpc(vpc: AppNode, children: AppNode[], byId: Map<string, AppNode>): { vpc: AppNode; placedChildren: AppNode[] } {
  const subnets = children.filter((n) => n.data.serviceType === 'subnet');
  const attachments = children.filter((n) => n.data.serviceType !== 'subnet'); // IGW etc.

  // 1) Layout subnet contents and size subnets.
  const subnetChildrenMap = new Map<string, AppNode[]>();
  for (const subnet of subnets) {
    // Children of subnet come from global byId (already cloned in caller context)
    const kids = [...byId.values()].filter((n) => n.parentId === subnet.id);
    subnetChildrenMap.set(subnet.id, kids);
  }

  const laidOutSubnets: AppNode[] = [];
  const laidOutSubnetChildren: AppNode[] = [];
  for (const subnet of sortByCurrentAbsPosition(subnets, byId)) {
    const kids = subnetChildrenMap.get(subnet.id) ?? [];
    const result = layoutChildrenInSubnet(subnet, kids, byId);
    laidOutSubnets.push(result.subnet);
    laidOutSubnetChildren.push(...result.children);
  }

  // 2) Determine AZ columns.
  const columns = [...new Set(laidOutSubnets.flatMap((s) => getSubnetAzKeys(s)))].filter((a) => a !== '__unknown__').sort();
  const effectiveColumns = columns.length > 0 ? columns : ['__single__'];

  // 3) Group subnets by tier rows.
  const rowsMap = new Map<number, AppNode[]>();
  for (const subnet of laidOutSubnets) {
    const rank = getTierRank(subnet);
    rowsMap.set(rank, [...(rowsMap.get(rank) ?? []), subnet]);
  }
  const rowRanks = [...rowsMap.keys()].sort((a, b) => a - b);

  // 4) Column widths from subnet sizes.
  const colWidths: number[] = Array.from({ length: effectiveColumns.length }, () => LAYOUT.SUBNET_MIN_WIDTH as number);
  for (const subnet of laidOutSubnets) {
    const { start, span } = azSpan(subnet, effectiveColumns);
    const size = getNodeSize(subnet);
    if (span <= 1) {
      colWidths[start] = Math.max(colWidths[start], Math.round(size.width));
    } else {
      const spanWidth = colWidths.slice(start, start + span).reduce((s, w) => s + w, 0) + LAYOUT.VPC_SUBNET_GAP_X * (span - 1);
      if (size.width > spanWidth) {
        const extra = Math.ceil((size.width - spanWidth) / span);
        for (let i = start; i < start + span; i++) colWidths[i] += extra;
      }
    }
  }

  // 5) VPC attachments slot (IGW etc.) below header.
  const attachmentSizes = sortByCurrentAbsPosition(attachments, byId).map((node) => ({ node, size: getNodeSize(node) }));
  const attachmentSlotY: number = LAYOUT.VPC_HEADER_INSET + LAYOUT.VPC_ATTACHMENT_TOP_GAP;
  const attachmentContentH = attachmentSizes.length > 0 ? Math.max(...attachmentSizes.map((a) => a.size.height)) : 0;
  const attachmentSlotH: number = attachmentSizes.length > 0 ? Math.max(LAYOUT.VPC_ATTACHMENT_SLOT_MIN_HEIGHT, attachmentContentH + 16) : 0;
  const subnetsStartY: number = attachmentSlotY + (attachmentSlotH > 0 ? attachmentSlotH + LAYOUT.VPC_SUBNET_GAP_Y : 0);

  // 6) Place subnet rows.
  const placements = new Map<string, Pos>();
  let cursorY: number = subnetsStartY;
  let maxRight: number = LAYOUT.VPC_PADDING_X;
  for (const rank of rowRanks) {
    const rowSubnets = (rowsMap.get(rank) ?? []).sort((a, b) => {
      const aa = azSpan(a, effectiveColumns).start;
      const bb = azSpan(b, effectiveColumns).start;
      if (aa !== bb) return aa - bb;
      const pa = absPosition(a, byId);
      const pb = absPosition(b, byId);
      if (pa.x !== pb.x) return pa.x - pb.x;
      return a.id.localeCompare(b.id);
    });

    let rowHeight: number = 0;
    for (const subnet of rowSubnets) {
      const { start, span } = azSpan(subnet, effectiveColumns);
      const x = LAYOUT.VPC_PADDING_X + colWidths.slice(0, start).reduce((s, w) => s + w + LAYOUT.VPC_SUBNET_GAP_X, 0);
      const subnetW = span === 1
        ? colWidths[start]
        : colWidths.slice(start, start + span).reduce((s, w) => s + w, 0) + LAYOUT.VPC_SUBNET_GAP_X * (span - 1);
      const idx = laidOutSubnets.findIndex((n) => n.id === subnet.id);
      if (idx >= 0) {
        const s = getNodeSize(laidOutSubnets[idx]);
        if (Math.round(subnetW) !== s.width) {
          laidOutSubnets[idx] = setContainerSize(laidOutSubnets[idx], { width: subnetW, height: s.height });
        }
      }
      const current = laidOutSubnets.find((n) => n.id === subnet.id) ?? subnet;
      rowHeight = Math.max(rowHeight, getNodeSize(current).height);
      placements.set(subnet.id, { x: Math.round(x), y: Math.round(cursorY) });
      maxRight = Math.max(maxRight, x + subnetW);
    }

    // Normalize row heights.
    for (const subnet of rowSubnets) {
      const idx = laidOutSubnets.findIndex((n) => n.id === subnet.id);
      if (idx >= 0) {
        const s = getNodeSize(laidOutSubnets[idx]);
        if (s.height < rowHeight) laidOutSubnets[idx] = setContainerSize(laidOutSubnets[idx], { width: s.width, height: rowHeight });
      }
    }

    cursorY += rowHeight + LAYOUT.VPC_SUBNET_GAP_Y;
  }

  const subnetsBottom = rowRanks.length > 0 ? cursorY - LAYOUT.VPC_SUBNET_GAP_Y : subnetsStartY;
  const contentRight = Math.max(maxRight, LAYOUT.VPC_PADDING_X + colWidths.reduce((s, w) => s + w, 0) + LAYOUT.VPC_SUBNET_GAP_X * Math.max(0, colWidths.length - 1));

  // 7) Place attachments in a dedicated slot (centered over content width).
  const attachmentTotalW = attachmentSizes.reduce((s, a) => s + a.size.width, 0) + LAYOUT.VPC_ATTACHMENT_GAP_X * Math.max(0, attachmentSizes.length - 1);
  let attachX: number = Math.max(LAYOUT.VPC_PADDING_X, Math.round((contentRight - attachmentTotalW) / 2));
  const placedAttachments = attachmentSizes.map(({ node, size }) => {
    const placed = {
      ...node,
      parentId: vpc.id,
      extent: 'parent' as const,
      position: {
        x: Math.round(attachX),
        y: Math.round(attachmentSlotY + Math.max(0, (attachmentSlotH - size.height) / 2)),
      },
    };
    attachX += size.width + LAYOUT.VPC_ATTACHMENT_GAP_X;
    return placed;
  });

  // Ensure VPC is wide enough for attachment row too.
  const attachmentsRight = attachmentSizes.length > 0
    ? Math.max(LAYOUT.VPC_PADDING_X, Math.round((contentRight - attachmentTotalW) / 2)) + attachmentTotalW
    : LAYOUT.VPC_PADDING_X;

  const vpcWidth = Math.max(LAYOUT.VPC_MIN_WIDTH, Math.ceil(Math.max(contentRight, attachmentsRight) + LAYOUT.VPC_PADDING_X));
  const vpcHeight = Math.max(LAYOUT.VPC_MIN_HEIGHT, Math.ceil(subnetsBottom + LAYOUT.VPC_PADDING_BOTTOM));

  // If attachments were centered against a narrower content, re-center against final width.
  const finalAttachmentTotalW = attachmentTotalW;
  let finalAttachX: number = Math.max(LAYOUT.VPC_PADDING_X, Math.round((vpcWidth - finalAttachmentTotalW) / 2));
  const centeredAttachments = placedAttachments.map((node) => {
    const size = getNodeSize(node);
    const next = { ...node, position: { ...node.position, x: Math.round(finalAttachX) } };
    finalAttachX += size.width + LAYOUT.VPC_ATTACHMENT_GAP_X;
    return next;
  });

  const placedSubnets = laidOutSubnets.map((s) => ({
    ...s,
    parentId: vpc.id,
    extent: 'parent' as const,
    position: placements.get(s.id) ?? { x: LAYOUT.VPC_PADDING_X, y: subnetsStartY },
  }));

  return {
    vpc: setContainerSize(vpc, { width: vpcWidth, height: vpcHeight }),
    placedChildren: [...centeredAttachments, ...placedSubnets, ...laidOutSubnetChildren],
  };
}

/**
 * Deterministic, compound-aware layout for challenge graphs.
 * - Preserves parentId/extent relationships.
 * - Reserves header/badge insets for VPC and subnet containers.
 * - Sizes subnets to fit children (with minimums).
 * - Arranges subnets into AZ columns / public-private rows.
 * - Places VPC-level attachments in a dedicated non-overlapping slot.
 * - Places external clients outside the VPC with edge-label clearance.
 */
export function layoutChallengeGraph(nodes: AppNode[]): AppNode[] {
  if (nodes.length === 0) return nodes;
  const hasVpc = nodes.some((n) => n.data.serviceType === 'vpc' && !n.parentId);
  if (!hasVpc) return nodes;

  const cloned = nodes.map(cloneNode);
  const byId = new Map(cloned.map((n) => [n.id, n]));
  const result = new Map<string, AppNode>(cloned.map((n) => [n.id, n]));

  const vpcs = cloned.filter((n) => n.data.serviceType === 'vpc' && !n.parentId);
  const topLevel = cloned.filter((n) => !n.parentId);

  // Layout each VPC compound.
  const vpcBounds = new Map<string, { pos: Pos; size: Size }>();
  let nextVpcX: number = 280; // leave room for external clients on the left
  const topY = 60;

  // First pass: layout internals and sizes.
  const vpcLayouts: Array<{ vpc: AppNode; placedChildren: AppNode[]; originalAbs: Pos }> = [];
  for (const vpc of sortByCurrentAbsPosition(vpcs, byId)) {
    const children = cloned.filter((n) => n.parentId === vpc.id);
    // include nested descendants by looking up in byId map; layoutVpc will pull subnet children itself
    const { vpc: laidOutVpc, placedChildren } = layoutVpc(vpc, children, byId);
    vpcLayouts.push({ vpc: laidOutVpc, placedChildren, originalAbs: absPosition(vpc, byId) });
  }

  // Position VPCs and their children.
  // Keep VPCs in original left-to-right order, but deterministic.
  const orderedVpcs = vpcLayouts.sort((a, b) => {
    if (a.originalAbs.x !== b.originalAbs.x) return a.originalAbs.x - b.originalAbs.x;
    if (a.originalAbs.y !== b.originalAbs.y) return a.originalAbs.y - b.originalAbs.y;
    return a.vpc.id.localeCompare(b.vpc.id);
  });

  // Determine left margin based on external clients.
  const externalClients = topLevel.filter((n) => n.data.serviceType === 'client');
  const externalOthers = topLevel.filter((n) => n.data.serviceType !== 'client' && n.data.serviceType !== 'vpc');
  const maxClientW = externalClients.reduce<number>((m, n) => Math.max(m, getNodeSize(n).width), LAYOUT.DEFAULT_SERVICE_W);
  const leftMargin: number = externalClients.length > 0 ? 60 + maxClientW + LAYOUT.EXTERNAL_GAP_X : 60;

  for (const { vpc, placedChildren } of orderedVpcs) {
    const vpcPos: Pos = { x: leftMargin + (nextVpcX - 280), y: topY };
    const sizedVpc = { ...vpc, parentId: undefined, extent: undefined, position: vpcPos };
    result.set(vpc.id, sizedVpc);
    vpcBounds.set(vpc.id, { pos: vpcPos, size: getNodeSize(sizedVpc) });

    // Place children (positions are local to vpc).
    for (const child of placedChildren) {
      result.set(child.id, child);
    }
    // Also ensure any descendants not returned (shouldn't happen) keep parent relationship.
    nextVpcX += getNodeSize(sizedVpc).width + LAYOUT.TOP_LEVEL_GAP_X;
  }

  // 8) Place external clients to the left of the primary VPC, vertically centered.
  const primaryVpc = orderedVpcs[0];
  const primaryBounds = primaryVpc ? vpcBounds.get(primaryVpc.vpc.id) : undefined;
  if (externalClients.length > 0) {
    const orderedClients = sortByCurrentAbsPosition(externalClients, byId);
    const totalH = orderedClients.reduce((s, n) => s + getNodeSize(n).height, 0) + LAYOUT.EXTERNAL_STACK_GAP * Math.max(0, orderedClients.length - 1);
    const vpcCenterY = primaryBounds ? primaryBounds.pos.y + primaryBounds.size.height / 2 : topY + 200;
    let y: number = Math.round(vpcCenterY - totalH / 2);
    const minY = primaryBounds ? primaryBounds.pos.y + LAYOUT.VPC_HEADER_INSET : topY;
    if (y < minY) y = minY;
    for (const client of orderedClients) {
      const size = getNodeSize(client);
      const x = primaryBounds ? primaryBounds.pos.x - LAYOUT.EXTERNAL_GAP_X - size.width : 60;
      result.set(client.id, { ...client, parentId: undefined, extent: undefined, position: { x: Math.round(x), y: Math.round(y) } });
      y += size.height + LAYOUT.EXTERNAL_STACK_GAP;
    }
  }

  // 9) Place other top-level non-vpc/non-client nodes (e.g. S3, CloudFront in templates) to the right of rightmost VPC.
  if (externalOthers.length > 0) {
    const ordered = sortByCurrentAbsPosition(externalOthers, byId);
    let rightEdge: number = 60;
    for (const b of vpcBounds.values()) rightEdge = Math.max(rightEdge, b.pos.x + b.size.width);
    const baseX = vpcBounds.size > 0 ? rightEdge + LAYOUT.TOP_LEVEL_GAP_X : 60;
    let y: number = topY + LAYOUT.VPC_HEADER_INSET;
    for (const node of ordered) {
      const size = getNodeSize(node);
      result.set(node.id, { ...node, parentId: undefined, extent: undefined, position: { x: Math.round(baseX), y: Math.round(y) } });
      y += size.height + LAYOUT.EXTERNAL_STACK_GAP;
    }
  }

  // 10) Any remaining top-level nodes not handled (e.g. VPC-less graphs) - keep them but nudge to avoid negative positions.
  for (const node of cloned) {
    if (!result.has(node.id)) {
      // Should not happen, but preserve.
      result.set(node.id, node);
    }
  }

  return cloned.map((n) => result.get(n.id) ?? n);
}
