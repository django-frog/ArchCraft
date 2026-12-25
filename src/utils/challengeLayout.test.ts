import assert from 'node:assert/strict';
import test from 'node:test';
import type { AppNode } from '../store/useArchStore';
import { createChallenge16Scenario } from '../data/challenge16';
import { AWS_CATALOG } from '../data/awsCatalog';
import { absPosition, getNodeSize, LAYOUT, layoutChallengeGraph } from './challengeLayout';

type Rect = { x: number; y: number; width: number; height: number };

function flowRect(node: AppNode, byId: Map<string, AppNode>): Rect {
  const pos = absPosition(node, byId);
  const size = getNodeSize(node);
  return { x: pos.x, y: pos.y, width: size.width, height: size.height };
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0 &&
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0
  );
}

function isAncestorOf(ancestorId: string, node: AppNode, byId: Map<string, AppNode>): boolean {
  let parentId = node.parentId;
  const seen = new Set<string>([node.id]);
  while (parentId && !seen.has(parentId)) {
    if (parentId === ancestorId) return true;
    seen.add(parentId);
    parentId = byId.get(parentId)?.parentId;
  }
  return false;
}

function parentContentBox(parent: AppNode, rect: Rect): Rect {
  const isVpc = parent.data.serviceType === 'vpc';
  const left = isVpc ? LAYOUT.VPC_PADDING_X : LAYOUT.SUBNET_PADDING_X;
  const top = isVpc ? LAYOUT.VPC_HEADER_INSET : LAYOUT.SUBNET_HEADER_INSET;
  const bottom = isVpc ? LAYOUT.VPC_PADDING_BOTTOM : LAYOUT.SUBNET_PADDING_BOTTOM;
  return {
    x: rect.x + left,
    y: rect.y + top,
    width: rect.width - left - left,
    height: rect.height - top - bottom,
  };
}

function assertLayoutInvariants(nodes: AppNode[], label: string): void {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const rects = new Map(nodes.map((n) => [n.id, flowRect(n, byId)]));

  // 1) No two non-ancestor nodes overlap in flow space.
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i];
      const b = nodes[j];
      if (isAncestorOf(a.id, b, byId) || isAncestorOf(b.id, a, byId)) continue;
      const ra = rects.get(a.id)!;
      const rb = rects.get(b.id)!;
      assert.equal(
        overlaps(ra, rb),
        false,
        `${label}: non-ancestor nodes "${a.id}" ${JSON.stringify(ra)} and "${b.id}" ${JSON.stringify(rb)} overlap`
      );
    }
  }

  // 2) Every child stays inside its parent container's content box (below header chrome).
  for (const node of nodes) {
    if (!node.parentId) continue;
    const parent = byId.get(node.parentId);
    assert.ok(parent, `${label}: missing parent "${node.parentId}" for "${node.id}"`);
    assert.equal(AWS_CATALOG[parent.data.serviceType]?.isContainer, true);
    const child = rects.get(node.id)!;
    const content = parentContentBox(parent, rects.get(parent.id)!);
    const tolerance = 0.5; // rounding tolerance for integer layout coordinates
    assert.ok(
      child.x >= content.x - tolerance &&
        child.y >= content.y - tolerance &&
        child.x + child.width <= content.x + content.width + tolerance &&
        child.y + child.height <= content.y + content.height + tolerance,
      `${label}: child "${node.id}" ${JSON.stringify(child)} escapes content box of "${parent.id}" ${JSON.stringify(content)}`
    );
    assert.ok(
      child.y > rects.get(parent.id)!.y + (parent.data.serviceType === 'vpc' ? LAYOUT.VPC_HEADER_INSET - 1 : LAYOUT.SUBNET_HEADER_INSET - 1),
      `${label}: child "${node.id}" overlaps header chrome of "${parent.id}"`
    );
  }

  // 3) External client nodes do not intersect any VPC bounding box.
  const vpcs = nodes.filter((n) => n.data.serviceType === 'vpc');
  const clients = nodes.filter((n) => n.data.serviceType === 'client' && !n.parentId);
  assert.ok(clients.length > 0, `${label}: fixture should contain external clients`);
  for (const client of clients) {
    for (const vpc of vpcs) {
      assert.equal(
        overlaps(rects.get(client.id)!, rects.get(vpc.id)!),
        false,
        `${label}: external client "${client.id}" intersects VPC "${vpc.id}"`
      );
    }
  }
}

/** Multi-AZ VPC fixture built on Challenge 16: IGW, public/private subnets, clients, resource cards. */
function createFixture(): AppNode[] {
  const scenario = createChallenge16Scenario();
  const nodes = scenario.nodes.map((n) => ({ ...n, position: { ...n.position } }));

  // Additional resource cards and a second client to exercise sibling spacing.
  nodes.push(
    {
      id: 'web-store-b',
      type: 'serviceNode',
      parentId: 'public-b',
      extent: 'parent',
      position: { x: 40, y: 60 },
      data: {
        label: 'web-store-b',
        serviceType: 'ec2',
        config: { instanceType: 't3.medium', count: 1 },
        securityGroupIds: [],
      },
    },
    {
      id: 'api-worker',
      type: 'serviceNode',
      parentId: 'private-a',
      extent: 'parent',
      position: { x: 40, y: 60 },
      data: {
        label: 'api-worker',
        serviceType: 'ec2',
        config: { instanceType: 't3.medium', count: 2 },
        securityGroupIds: [],
      },
    },
    {
      id: 'ops-client',
      type: 'serviceNode',
      position: { x: -260, y: 420 },
      data: {
        label: 'ops-client',
        serviceType: 'client',
        config: { platform: 'Internal Ops' },
        securityGroupIds: [],
      },
    }
  );
  return nodes;
}

test('layoutChallengeGraph normalizes multi-AZ VPC challenge fixture without overlaps', () => {
  const fixture = createFixture();
  const laidOut = layoutChallengeGraph(fixture);
  assertLayoutInvariants(laidOut, 'default-size pass');
});

test('layoutChallengeGraph respects measured card sizes and stays deterministic', () => {
  const fixture = createFixture();
  // Simulate React Flow measurements: taller cards, plus stale container measurements
  // carried over from the pre-layout mount pass.
  const measured = fixture.map((node) => {
    if (AWS_CATALOG[node.data.serviceType]?.isContainer) {
      return { ...node, measured: { width: 100, height: 100 } };
    }
    return {
      ...node,
      measured: { width: 196, height: node.data.serviceType === 'client' ? 112 : 140 },
    };
  });

  const first = layoutChallengeGraph(measured);
  assertLayoutInvariants(first, 'measured pass');

  const second = layoutChallengeGraph(first);
  assertLayoutInvariants(second, 'settled pass');
  assert.deepEqual(
    second.map((n) => ({ id: n.id, position: n.position, width: n.width, height: n.height })),
    first.map((n) => ({ id: n.id, position: n.position, width: n.width, height: n.height })),
    'layout should be idempotent when re-run on already-normalized nodes'
  );
});
