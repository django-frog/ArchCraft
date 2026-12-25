import { useCallback, useEffect, useMemo } from 'react';
import type { DragEvent } from 'react';
import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  ConnectionMode,
  Controls,
  MiniMap,
  ReactFlow,
  useNodesInitialized,
  useReactFlow,
  useUpdateNodeInternals,
  type IsValidConnection,
  type EdgeTypes,
  type NodeTypes,
  type OnNodeDrag,
  type OnMoveEnd,
  type OnInit,
  type OnSelectionChangeFunc,
} from '@xyflow/react';
import { ReadOnlyContext } from '../context/ReadOnlyContext';
import { AWS_CATALOG, multiAzSubnetConfig } from '../data/awsCatalog';
import {
  type AppEdge,
  type AppNode,
  useArchStore,
} from '../store/useArchStore';
import { useUiStore } from '../store/useUiStore';
import { THEME_RUNTIME } from '../theme';
import type { AwsNodeData, AwsServiceType } from '../types/architecture';
import DynamicEdge from './edges/DynamicEdge';
import ContainerNode from './nodes/ContainerNode';
import ServiceNode from './nodes/ServiceNode';
import ShortcutHud from './ShortcutHud';

const nodeTypes: NodeTypes = {
  containerNode: ContainerNode,
  serviceNode: ServiceNode,
};

// Overriding the built-in names keeps saved projects and challenges working unchanged.
const edgeTypes: EdgeTypes = {
  smoothstep: DynamicEdge,
  default: DynamicEdge,
  step: DynamicEdge,
  straight: DynamicEdge,
};

interface Point {
  x: number;
  y: number;
}

interface Rect extends Point {
  width: number;
  height: number;
}

function toNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/** Absolute canvas rect, walking up the parent chain for nested nodes. */
function getNodeRect(node: AppNode, nodes: AppNode[]): Rect {
  let x = node.position.x;
  let y = node.position.y;
  let parentId = node.parentId;
  const visited = new Set<string>([node.id]);

  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = nodes.find((candidate) => candidate.id === parentId);
    if (!parent) break;
    x += parent.position.x;
    y += parent.position.y;
    parentId = parent.parentId;
  }

  return {
    x,
    y,
    width: node.measured?.width ?? toNumber(node.style?.width, 196),
    height: node.measured?.height ?? toNumber(node.style?.height, 96),
  };
}

function containsPoint(rect: Rect, point: Point): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

function isDescendantOf(candidate: AppNode, ancestorId: string, nodes: AppNode[]): boolean {
  let parentId = candidate.parentId;
  const visited = new Set<string>();
  while (parentId && !visited.has(parentId)) {
    if (parentId === ancestorId) return true;
    visited.add(parentId);
    parentId = nodes.find((candidateNode) => candidateNode.id === parentId)?.parentId;
  }
  return false;
}

/** Only valid container parents for a given service type. */
function getAllowedParentTypes(serviceType: AwsServiceType): AwsServiceType[] {
  if (serviceType === 'vpc') return []; // VPCs are always top-level
  if (serviceType === 'subnet') return ['vpc']; // Subnets belong to a VPC
  if (serviceType === 'vpc-peering') return []; // Peering is a cross-VPC relationship, top-level
  return ['subnet', 'vpc']; // Resources prefer a Subnet, but may sit directly in a VPC
}

function rectIntersectionArea(a: Rect, b: Rect): number {
  const xOverlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const yOverlap = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return xOverlap * yOverlap;
}

/** Innermost eligible container under a canvas point (or overlapping rect), excluding a dragged subtree. */
function findContainer(
  point: Point,
  nodes: AppNode[],
  excludeId?: string,
  allowedTypes?: AwsServiceType[],
  nodeRect?: Rect
): AppNode | undefined {
  const candidates = nodes.filter((node) => {
    if (!AWS_CATALOG[node.data.serviceType]?.isContainer) return false;
    if (allowedTypes && !allowedTypes.includes(node.data.serviceType)) return false;
    if (excludeId && (node.id === excludeId || isDescendantOf(node, excludeId, nodes))) return false;
    const rect = getNodeRect(node, nodes);
    if (containsPoint(rect, point)) return true;
    if (nodeRect) {
      const overlap = rectIntersectionArea(rect, nodeRect);
      const nodeArea = Math.max(1, nodeRect.width * nodeRect.height);
      return overlap / nodeArea >= 0.35;
    }
    return false;
  });

  return candidates.sort((a, b) => {
    const aRect = getNodeRect(a, nodes);
    const bRect = getNodeRect(b, nodes);
    return aRect.width * aRect.height - bRect.width * bRect.height;
  })[0];
}

function CanvasBoardInner({
  focusMode,
  readOnly,
  skipInitialFitView,
}: {
  focusMode: boolean;
  readOnly: boolean;
  skipInitialFitView: boolean;
}) {
  const theme = useUiStore((s) => s.theme);
  const runtime = THEME_RUNTIME[theme];
  const nodes = useArchStore((s) => s.nodes);
  const edges = useArchStore((s) => s.edges);
  const onNodesChange = useArchStore((s) => s.onNodesChange);
  const onEdgesChange = useArchStore((s) => s.onEdgesChange);
  const onConnect = useArchStore((s) => s.onConnect);
  const addServiceNode = useArchStore((s) => s.addServiceNode);
  const setNodeParent = useArchStore((s) => s.setNodeParent);
  const setViewport = useArchStore((s) => s.setViewport);
  const setReactFlowInstance = useArchStore((s) => s.setReactFlowInstance);
  const pendingLayoutNonce = useArchStore((s) => s.pendingLayoutNonce);

  const { screenToFlowPosition, fitView } = useReactFlow<AppNode, AppEdge>();
  const updateNodeInternals = useUpdateNodeInternals();
  const nodesInitialized = useNodesInitialized();

  // Imported projects can carry selected flags; never show selection rings in review mode.
  const displayNodes = useMemo(
    () => (readOnly ? nodes.map((node) => (node.selected ? { ...node, selected: false } : node)) : nodes),
    [nodes, readOnly]
  );
  const displayEdges = useMemo(
    () => (readOnly ? edges.map((edge) => (edge.selected ? { ...edge, selected: false } : edge)) : edges),
    [edges, readOnly]
  );

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const rawType = event.dataTransfer.getData('application/aws-service');
      if (!rawType || !(rawType in AWS_CATALOG)) return;

      const serviceType = rawType as AwsServiceType;
      const variant = event.dataTransfer.getData('application/aws-variant');
      const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const currentNodes = useArchStore.getState().nodes;
      const container = findContainer(point, currentNodes, undefined, getAllowedParentTypes(serviceType));
      const containerRect = container ? getNodeRect(container, currentNodes) : undefined;

      addServiceNode(
        serviceType,
        containerRect
          ? { x: point.x - containerRect.x - 24, y: point.y - containerRect.y - 24 }
          : { x: point.x - 98, y: point.y - 42 },
        container?.id,
        serviceType === 'subnet' && variant === 'multi-az' ? multiAzSubnetConfig(useArchStore.getState().region) : undefined
      );
    },
    [addServiceNode, screenToFlowPosition]
  );

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  // Connections represent traffic between services, never between the
  // VPC/Subnet background boxes that merely group them on the canvas.
  const isValidConnection: IsValidConnection<AppEdge> = useCallback((connection) => {
    if (!connection.source || !connection.target || connection.source === connection.target) return false;
    const currentNodes = useArchStore.getState().nodes;
    const sourceNode = currentNodes.find((node) => node.id === connection.source);
    const targetNode = currentNodes.find((node) => node.id === connection.target);
    if (!sourceNode || !targetNode) return false;
    // One connection per direction between two services.
    const duplicate = useArchStore
      .getState()
      .edges.some((e) => e.source === connection.source && e.target === connection.target && e.id !== (connection as { id?: string }).id);
    if (duplicate) return false;
    return (
      !AWS_CATALOG[sourceNode.data.serviceType]?.isContainer &&
      !AWS_CATALOG[targetNode.data.serviceType]?.isContainer
    );
  }, []);

  const handleNodeDragStop: OnNodeDrag<AppNode> = useCallback(
    (_event, node) => {
      const serviceType = node.data.serviceType;
      const allowedTypes = getAllowedParentTypes(serviceType);
      if (allowedTypes.length === 0) return; // e.g. a VPC stays top-level

      const currentNodes = useArchStore.getState().nodes;
      const dragged = currentNodes.find((candidate) => candidate.id === node.id);
      if (!dragged) return;

      const rect = getNodeRect(dragged, currentNodes);
      const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      const target = findContainer(center, currentNodes, dragged.id, allowedTypes, rect);

      if ((target?.id ?? undefined) === dragged.parentId) return;

      const affectedIds = [
        dragged.id,
        ...currentNodes.filter((candidate) => isDescendantOf(candidate, dragged.id, currentNodes)).map((candidate) => candidate.id),
      ];

      if (target) {
        const targetRect = getNodeRect(target, currentNodes);
        setNodeParent(dragged.id, target.id, {
          x: center.x - targetRect.x - rect.width / 2,
          y: center.y - targetRect.y - rect.height / 2,
        });
      } else {
        setNodeParent(dragged.id, undefined, { x: rect.x, y: rect.y });
      }

      requestAnimationFrame(() => updateNodeInternals(affectedIds));
    },
    [setNodeParent, updateNodeInternals]
  );

  const handleSelectionChange: OnSelectionChangeFunc<AppNode, AppEdge> = useCallback(({ nodes: selectedNodes, edges: selectedEdges }) => {
    const nodeId = selectedNodes[0]?.id ?? null;
    const edgeId = selectedEdges[0]?.id ?? null;
    const state = useArchStore.getState();
    if (state.selectedNodeId === nodeId && state.selectedEdgeId === edgeId) return;

    if (nodeId) state.setSelectedNode(nodeId);
    else if (edgeId) state.setSelectedEdge(edgeId);
    else {
      state.setSelectedNode(null);
      state.setSelectedEdge(null);
    }
  }, []);

  const handleInit: OnInit<AppNode, AppEdge> = useCallback(
    (instance) => {
      setReactFlowInstance(instance);
      // A shared link is imported from App's effect before React Flow reports
      // onInit, so apply that saved camera as soon as the instance is ready.
      const savedViewport = useArchStore.getState().viewport;
      if (skipInitialFitView && savedViewport) {
        void instance.setViewport(savedViewport);
      } else {
        setViewport(instance.getViewport());
      }
    },
    [setReactFlowInstance, setViewport, skipInitialFitView]
  );

  const handleMoveEnd: OnMoveEnd = useCallback(
    (_event, viewport) => {
      setViewport({ x: viewport.x, y: viewport.y, zoom: viewport.zoom });
    },
    [setViewport]
  );

  // Settle challenge graph layout once node dimensions are measured, then fitView once.
  useEffect(() => {
    if (!pendingLayoutNonce || !nodesInitialized) return;
    // Defer to the next frame so React Flow's measured node state is fully committed.
    const frame = requestAnimationFrame(() => {
      useArchStore.getState().applyLayoutAndFit(pendingLayoutNonce);
    });
    return () => cancelAnimationFrame(frame);
  }, [pendingLayoutNonce, nodesInitialized]);

  // Entering focus mode: drop selection outlines and re-frame the diagram in the full-width canvas.
  useEffect(() => {
    if (!focusMode) return;
    useArchStore.getState().setSelectedNode(null);
    const frame = requestAnimationFrame(() => {
      void fitView({ duration: 400, padding: 0.12 });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusMode, fitView]);

  // Shift + drag draws a marquee instead of panning the canvas (editing only).
  return (
    <div className="relative h-full w-full">
      <ReadOnlyContext.Provider value={readOnly}>
        <ReactFlow<AppNode, AppEdge>
          nodes={displayNodes}
          edges={displayEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={readOnly ? undefined : onNodesChange}
          onEdgesChange={readOnly ? undefined : onEdgesChange}
          onConnect={readOnly ? undefined : onConnect}
          connectionRadius={48}
          elevateEdgesOnSelect
          connectionLineType={ConnectionLineType.SmoothStep}
          autoPanOnConnect
          isValidConnection={isValidConnection}
          onSelectionChange={readOnly ? undefined : handleSelectionChange}
          onInit={handleInit}
          onMoveEnd={handleMoveEnd}
          onDrop={readOnly ? undefined : handleDrop}
          onDragOver={readOnly ? undefined : handleDragOver}
          onNodeDragStop={readOnly ? undefined : handleNodeDragStop}
          nodesDraggable={!readOnly}
          nodesConnectable={!readOnly}
          elementsSelectable={!readOnly}
          edgesReconnectable={false}
          forceColorMode={theme}
          connectionMode={ConnectionMode.Loose}
          deleteKeyCode={null}
          selectionKeyCode={readOnly ? null : 'Shift'}
          fitView={!skipInitialFitView && pendingLayoutNonce === 0}
          fitViewOptions={{ padding: 0.18 }}
          minZoom={0.2}
          maxZoom={1.8}
          defaultEdgeOptions={{ type: 'smoothstep', zIndex: 300 }}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1} color={runtime.gridDot} />
          {!focusMode && (
            <>
              <Controls showInteractive={false} />
              {!readOnly && (
                <MiniMap
                  pannable
                  zoomable
                  maskColor={runtime.minimapMask}
                  nodeColor={(node) => AWS_CATALOG[(node.data as AwsNodeData).serviceType]?.color ?? runtime.nodeFallback}
                />
              )}
            </>
          )}
        </ReactFlow>
      </ReadOnlyContext.Provider>
      {!readOnly && <ShortcutHud />}
    </div>
  );
}

export default function CanvasBoard({
  focusMode = false,
  readOnly = false,
  skipInitialFitView = false,
}: {
  focusMode?: boolean;
  readOnly?: boolean;
  skipInitialFitView?: boolean;
}) {
  return <CanvasBoardInner focusMode={focusMode} readOnly={readOnly} skipInitialFitView={skipInitialFitView} />;
}
