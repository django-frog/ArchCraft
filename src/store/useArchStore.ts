import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import {
  addEdge,
  type Node,
  type Edge,
  type OnNodesChange,
  type OnEdgesChange,
  type OnConnect,
  type Connection,
  type ReactFlowInstance,
} from '@xyflow/react';
import type {
  AwsNodeData,
  AwsEdgeData,
  EdgeSide,
  CanvasViewport,
  AwsPricesFile,
  AwsServiceType,
  SecurityGroup,
  SecurityRule,
} from '../types/architecture';
import { AWS_CATALOG, getAvailabilityZones } from '../data/awsCatalog';
import { getRegionRates, loadAwsPrices } from '../data/pricingData';
import { getNodeCostEstimate } from '../utils/natTraffic';
import { DEFAULT_SGS, THREE_TIER_TEMPLATE, SERVERLESS_EVENT_TEMPLATE } from '../data/starterTemplates';
import type { ChallengeScenarioGraph } from '../data/challenge01';
import type { ArchCraftProjectFile } from '../utils/projectSerializer';
import { layoutChallengeGraph } from '../utils/challengeLayout';
import {
  createSnapshot,
  insertSnapshot,
  removeSelectedElements,
  type ClipboardSnapshot,
} from '../utils/clipboard';

export type AppNode = Node<AwsNodeData>;
export type AppEdge = Edge<AwsEdgeData>;

export const ARCH_SESSION_STORAGE_KEY = 'aws-archcraft-session-v1';
export const BLANK_PROJECT_NAME = 'Untitled AWS Architecture';

/** Realistic protocol/port defaults inferred from the two services being connected. */
const isSide = (h: string | null | undefined): h is EdgeSide => h === 'top' || h === 'right' || h === 'bottom' || h === 'left';

export function getDefaultEdgeData(targetNode?: AppNode, sourceNode?: AppNode): AwsEdgeData {
  const config = targetNode?.data.config ?? {};
  const sourceType = sourceNode?.data.serviceType;
  const targetType = targetNode?.data.serviceType;

  // Event-driven relationships get purpose-built labels so the challenge
  // evaluator and the exported diagram can tell them apart at a glance.
  if (sourceType === 'sqs' && targetType === 'sqs') {
    return { protocol: 'SQS', port: '—', label: 'Redrive policy', relationship: 'redrive' };
  }
  if (sourceType === 'worker' && targetType === 'sqs') {
    return { protocol: 'SQS', port: '443', label: 'Delete / visibility', relationship: 'consume' };
  }
  if (sourceType === 'sqs' && targetType === 'worker') {
    return { protocol: 'SQS', port: '443', label: 'Poll messages', relationship: 'consume' };
  }
  if (sourceType === 'sns' && targetType === 'sqs') {
    return { protocol: 'HTTPS', port: '443', label: 'SNS subscription', relationship: 'subscribe' };
  }
  if (sourceType === 'api' && targetType === 'sns') {
    return { protocol: 'HTTPS', port: '443', label: 'Publish event', relationship: 'publish' };
  }
  if (sourceType === 'api' && targetType === 'worker') {
    return { protocol: 'HTTPS', port: '443', label: 'Synchronous call', relationship: 'invoke' };
  }

  let protocol = 'TCP';
  let port = '443';

  switch (targetNode?.data.serviceType) {
    case 'rds': {
      const engine = String(config.engine ?? '').trim().toLowerCase();
      if (/sql\s*server|mssql/.test(engine)) {
        port = '1433';
      } else if (engine.includes('mysql') || engine.includes('mariadb')) {
        port = '3306';
      } else {
        port = '5432';
      }
      break;
    }
    case 'elasticache':
      port = String(config.engine ?? '').toLowerCase().includes('memcached') ? '11211' : '6379';
      break;
    case 'ec2':
      protocol = 'HTTP';
      port = '8080';
      break;
    case 'alb':
    case 'cloudfront':
    case 'igw':
    case 's3':
    case 'sns':
    case 'sqs':
    case 'dynamodb':
    case 'lambda':
    case 'api':
      protocol = 'HTTPS';
      port = '443';
      break;
    default:
      // Containers and other services have no well-known application port.
      protocol = 'TCP';
      port = '443';
  }

  return { protocol, port, label: `${protocol} :${port}` };
}

interface ArchState {
  projectName: string;
  region: string;
  nodes: AppNode[];
  edges: AppEdge[];
  securityGroups: SecurityGroup[];
  /** Last known canvas camera, restored when importing a project or shared link. */
  viewport?: CanvasViewport;
  /** Live React Flow instance registered by the canvas; never persisted. */
  reactFlowInstance: ReactFlowInstance<AppNode, AppEdge> | null;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  /** App-owned clipboard for copy / cut / paste; deliberately not persisted. */
  clipboard: ClipboardSnapshot | null;
  /** Incremented when a challenge/graph load needs a measured-layout settle + fitView. */
  pendingLayoutNonce: number;
  prices: AwsPricesFile | null;
  pricingStatus: 'loading' | 'ready' | 'fallback';

  initializePricing: () => Promise<void>;
  setProjectName: (name: string) => void;
  setRegion: (region: string) => void;
  setSelectedNode: (id: string | null) => void;
  setSelectedEdge: (id: string | null) => void;
  setViewport: (viewport: CanvasViewport) => void;
  setReactFlowInstance: (instance: ReactFlowInstance<AppNode, AppEdge> | null) => void;

  onNodesChange: OnNodesChange<AppNode>;
  onEdgesChange: OnEdgesChange<AppEdge>;
  onConnect: OnConnect;
  selectEdge: (edgeId: string) => void;
  reverseEdge: (edgeId: string) => void;
  deleteEdge: (edgeId: string) => void;
  /** Moves one end of an edge to another service node. Returns false if the move is not allowed. */
  reattachEdge: (edgeId: string, end: 'source' | 'target', nodeId: string) => boolean;
  resetEdgeRouting: (edgeId: string) => void;

  addServiceNode: (
    serviceType: AwsServiceType,
    position?: { x: number; y: number },
    parentId?: string,
    configOverride?: Record<string, unknown>
  ) => void;
  updateNodeConfig: (nodeId: string, configPatch: Record<string, any>) => void;
  updateNodeLabel: (nodeId: string, label: string) => void;
  toggleNodeSecurityGroup: (nodeId: string, sgId: string) => void;
  setNodeParent: (nodeId: string, parentId: string | undefined, adjustedPos: { x: number; y: number }) => void;
  /** All clipboard actions return the number of affected items for HUD feedback. */
  copySelected: () => number;
  cutSelected: () => number;
  pasteClipboard: () => number;
  duplicateSelected: () => number;
  deleteSelected: () => number;

  updateEdgeData: (edgeId: string, dataPatch: Partial<AwsEdgeData>) => void;
  updateEdgeMeta: (edgeId: string, metaPatch: Partial<Pick<AppEdge, 'animated' | 'type'>>) => void;

  addSecurityGroup: (sg: Omit<SecurityGroup, 'id'>) => void;
  addSecurityRule: (sgId: string, rule: Omit<SecurityRule, 'id'>) => void;
  removeSecurityRule: (sgId: string, ruleId: string) => void;
  deleteSecurityGroup: (sgId: string) => void;

  loadTemplate: (templateKey: 'three-tier' | 'serverless-event' | 'blank') => void;
  /** Empties the canvas (nodes, edges, security groups, camera and selection). */
  clearCanvas: () => void;
  /** Replaces the whole canvas with a challenge's starting graph (fresh copies only). */
  loadScenario: (scenario: ChallengeScenarioGraph) => void;
  importProject: (project: ArchCraftProjectFile) => void;
  applyLayoutAndFit: (nonce: number) => void;
  getTotalMonthlyCost: () => number;
}

export const useArchStore = create<ArchState>()(
  persist(
    (set, get) => ({
      projectName: BLANK_PROJECT_NAME,
      region: 'us-east-1',
      nodes: [],
      edges: [],
      securityGroups: [],
      viewport: undefined,
      reactFlowInstance: null,
      selectedNodeId: null,
      selectedEdgeId: null,
      clipboard: null,
      pendingLayoutNonce: 0,
      prices: null,
      pricingStatus: 'loading',

      initializePricing: async () => {
        if (get().pricingStatus !== 'loading') return;
        const prices = await loadAwsPrices();
        set({ prices, pricingStatus: prices ? 'ready' : 'fallback' });
      },

      setProjectName: (projectName) => set({ projectName }),
      setRegion: (region) =>
        set((state) => {
          const zones = getAvailabilityZones(region);
          // Keep subnet AZs in sync with the selected region, preserving the
          // AZ letter where possible (e.g. us-east-1b -> eu-west-1b).
          const nodes = state.nodes.map((node) => {
            if (node.data.serviceType !== 'subnet') return node;
            const remap = (az: string) => {
              if (zones.includes(az)) return az;
              const letter = az.match(/[a-z]$/)?.[0];
              return letter ? (zones.find((zone) => zone.endsWith(letter)) ?? zones[0]) : zones[0];
            };
            const az = String(node.data.config.az || '');
            const azs = Array.isArray(node.data.config.azs) ? (node.data.config.azs as string[]) : [];
            const nextAzs = [...new Set(azs.map(remap))];
            if (zones.includes(az) && nextAzs.length === azs.length && nextAzs.every((a, i) => a === azs[i])) return node;
            return {
              ...node,
              data: { ...node.data, config: { ...node.data.config, az: remap(az), ...(azs.length ? { azs: nextAzs } : {}) } },
            };
          });
          return { region, nodes };
        }),
      setSelectedNode: (selectedNodeId) => set({ selectedNodeId, selectedEdgeId: null }),
      setSelectedEdge: (selectedEdgeId) => set({ selectedEdgeId, selectedNodeId: null }),
      setViewport: (viewport) => set({ viewport }),
      setReactFlowInstance: (reactFlowInstance) => set({ reactFlowInstance }),

      onNodesChange: (changes) => set({ nodes: changes.applyTo(get().nodes) }),
      onEdgesChange: (changes) => set({ edges: changes.applyTo(get().edges) }),
      selectEdge: (edgeId) =>
        set({
          edges: get().edges.map((e) => (e.selected === (e.id === edgeId) ? e : { ...e, selected: e.id === edgeId })),
          nodes: get().nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
          selectedEdgeId: edgeId,
          selectedNodeId: null,
        }),
      reverseEdge: (edgeId) =>
        set({
          edges: get().edges.map((e) => {
            if (e.id !== edgeId) return e;
            const d = e.data;
            const flipArrow = d?.arrow === 'start' ? 'end' : d?.arrow === 'end' || !d?.arrow ? 'start' : d.arrow;
            return {
              ...e,
              source: e.target,
              target: e.source,
              sourceHandle: e.targetHandle,
              targetHandle: e.sourceHandle,
              data: {
                ...(d as AwsEdgeData),
                sourceSide: d?.targetSide,
                targetSide: d?.sourceSide,
                sourceOffset: d?.targetOffset,
                targetOffset: d?.sourceOffset,
                arrow: flipArrow,
              },
            };
          }),
        }),
      deleteEdge: (edgeId) =>
        set({
          edges: get().edges.filter((e) => e.id !== edgeId),
          selectedEdgeId: get().selectedEdgeId === edgeId ? null : get().selectedEdgeId,
        }),
      reattachEdge: (edgeId, end, nodeId) => {
        const { edges, nodes } = get();
        const edge = edges.find((e) => e.id === edgeId);
        const node = nodes.find((n) => n.id === nodeId);
        if (!edge || !node || AWS_CATALOG[node.data.serviceType]?.isContainer) return false;
        const source = end === 'source' ? nodeId : edge.source;
        const target = end === 'target' ? nodeId : edge.target;
        if (source === target) return false;
        if (edges.some((e) => e.id !== edgeId && e.source === source && e.target === target)) return false;
        set({
          edges: edges.map((e) =>
            e.id === edgeId
              ? {
                  ...e,
                  source,
                  target,
                  ...(end === 'source' ? { sourceHandle: undefined } : { targetHandle: undefined }),
                  data: {
                    ...(e.data as AwsEdgeData),
                    ...(end === 'source' ? { sourceSide: undefined, sourceOffset: undefined } : { targetSide: undefined, targetOffset: undefined }),
                  },
                }
              : e
          ),
        });
        return true;
      },
      resetEdgeRouting: (edgeId) =>
        set({
          edges: get().edges.map((e) =>
            e.id === edgeId
              ? {
                  ...e,
                  sourceHandle: undefined,
                  targetHandle: undefined,
                  data: {
                    ...(e.data as AwsEdgeData),
                    sourceSide: undefined, targetSide: undefined, sourceOffset: undefined, targetOffset: undefined,
                    bend: undefined, stub: undefined, curvature: undefined, labelPos: undefined, labelDx: undefined, labelDy: undefined,
                  },
                }
              : e
          ),
        }),
      onConnect: (connection: Connection) => {
        const targetNode = get().nodes.find((node) => node.id === connection.target);
        const sourceNode = get().nodes.find((node) => node.id === connection.source);
        set({
          edges: addEdge(
            {
              ...connection,
              type: 'smoothstep',
              data: {
                ...getDefaultEdgeData(targetNode, sourceNode),
                ...(isSide(connection.sourceHandle) ? { sourceSide: connection.sourceHandle } : {}),
                ...(isSide(connection.targetHandle) ? { targetSide: connection.targetHandle } : {}),
              },
            },
            get().edges
          ),
        });
      },

      addServiceNode: (serviceType, position = { x: 160, y: 160 }, parentId, configOverride) => {
        const def = AWS_CATALOG[serviceType];
        const id = `${serviceType}-${Date.now().toString(36)}`;
        const isVpc = serviceType === 'vpc';
        const isSubnet = serviceType === 'subnet';

        const newNode: AppNode = {
          id,
          type: def.isContainer ? 'containerNode' : 'serviceNode',
          position,
          ...(parentId ? { parentId, extent: 'parent' as const } : {}),
          ...(isVpc ? { style: { width: 900, height: 620 } } : {}),
          ...(isSubnet ? { style: { width: 360, height: 420 } } : {}),
          data: {
            label: def.name,
            serviceType,
            config: { ...def.defaultConfig, ...(configOverride ?? {}) },
            securityGroupIds: [],
          },
          selected: true,
        };

        set({
          nodes: [
            ...get().nodes.map((node) => (node.selected ? { ...node, selected: false } : node)),
            newNode,
          ],
          selectedNodeId: id,
          selectedEdgeId: null,
        });
      },

      updateNodeConfig: (nodeId, configPatch) =>
        set({
          nodes: get().nodes.map((n) =>
            n.id === nodeId ? { ...n, data: { ...n.data, config: { ...n.data.config, ...configPatch } } } : n
          ),
        }),

      updateNodeLabel: (nodeId, label) =>
        set({
          nodes: get().nodes.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, label } } : n)),
        }),

      toggleNodeSecurityGroup: (nodeId, sgId) =>
        set({
          nodes: get().nodes.map((n) => {
            if (n.id !== nodeId) return n;
            const current = n.data.securityGroupIds || [];
            const exists = current.includes(sgId);
            return {
              ...n,
              data: {
                ...n.data,
                securityGroupIds: exists ? current.filter((id) => id !== sgId) : [...current, sgId],
              },
            };
          }),
        }),

      setNodeParent: (nodeId, parentId, adjustedPos) => {
        // Guard against cycles (a container cannot become its own descendant).
        const visited = new Set<string>();
        let currentId: string | undefined = parentId;
        while (currentId && !visited.has(currentId)) {
          if (currentId === nodeId) return;
          visited.add(currentId);
          currentId = get().nodes.find((n) => n.id === currentId)?.parentId;
        }

        set({
          nodes: get().nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  parentId,
                  extent: parentId ? ('parent' as const) : undefined,
                  position: adjustedPos,
                }
              : n
          ),
        });
      },

      copySelected: () => {
        const { nodes, edges, selectedNodeId, selectedEdgeId } = get();
        const snapshot = createSnapshot(nodes, edges, { nodeId: selectedNodeId, edgeId: selectedEdgeId });
        const count = snapshot.nodes.length + snapshot.edges.length;
        if (count > 0) set({ clipboard: snapshot });
        return count;
      },

      cutSelected: () => {
        const { nodes, edges, selectedNodeId, selectedEdgeId } = get();
        const refs = { nodeId: selectedNodeId, edgeId: selectedEdgeId };
        const snapshot = createSnapshot(nodes, edges, refs);
        const count = snapshot.nodes.length + snapshot.edges.length;
        if (count === 0) return 0;

        const removed = removeSelectedElements(nodes, edges, refs);
        set({
          nodes: removed.nodes,
          edges: removed.edges,
          clipboard: snapshot,
          selectedNodeId: null,
          selectedEdgeId: null,
        });
        return count;
      },

      pasteClipboard: () => {
        const { clipboard, nodes, edges } = get();
        if (!clipboard) return 0;

        const pasted = insertSnapshot(clipboard, nodes, edges);
        if (pasted.count === 0) return 0;

        set({
          nodes: pasted.nodes,
          edges: pasted.edges,
          selectedNodeId: pasted.selectedNodeId,
          selectedEdgeId: null,
        });
        return pasted.count;
      },

      duplicateSelected: () => {
        const { nodes, edges, selectedNodeId, selectedEdgeId } = get();
        const snapshot = createSnapshot(nodes, edges, { nodeId: selectedNodeId, edgeId: selectedEdgeId });
        if (snapshot.nodes.length === 0 && snapshot.edges.length === 0) return 0;

        const pasted = insertSnapshot(snapshot, nodes, edges);
        set({
          nodes: pasted.nodes,
          edges: pasted.edges,
          selectedNodeId: pasted.selectedNodeId,
          selectedEdgeId: null,
        });
        return pasted.count;
      },

      deleteSelected: () => {
        const { nodes, edges, selectedNodeId, selectedEdgeId } = get();
        const removed = removeSelectedElements(nodes, edges, {
          nodeId: selectedNodeId,
          edgeId: selectedEdgeId,
        });
        if (removed.count === 0) return 0;

        set({
          nodes: removed.nodes,
          edges: removed.edges,
          selectedNodeId: null,
          selectedEdgeId: null,
        });
        return removed.count;
      },

      updateEdgeData: (edgeId, dataPatch) =>
        set({
          edges: get().edges.map((e) =>
            e.id === edgeId ? { ...e, data: { ...(e.data || { protocol: 'TCP', port: '443' }), ...dataPatch } } : e
          ),
        }),

      updateEdgeMeta: (edgeId, metaPatch) =>
        set({
          edges: get().edges.map((e) => (e.id === edgeId ? { ...e, ...metaPatch } : e)),
        }),

      addSecurityGroup: (sg) =>
        set({
          securityGroups: [...get().securityGroups, { ...sg, id: `sg-${Date.now().toString(36)}` }],
        }),

      addSecurityRule: (sgId, rule) =>
        set({
          securityGroups: get().securityGroups.map((sg) =>
            sg.id === sgId
              ? { ...sg, rules: [...sg.rules, { ...rule, id: `rule-${Date.now().toString(36)}` }] }
              : sg
          ),
        }),

      removeSecurityRule: (sgId, ruleId) =>
        set({
          securityGroups: get().securityGroups.map((sg) =>
            sg.id === sgId ? { ...sg, rules: sg.rules.filter((r) => r.id !== ruleId) } : sg
          ),
        }),

      deleteSecurityGroup: (sgId) =>
        set({
          securityGroups: get().securityGroups.filter((sg) => sg.id !== sgId),
          nodes: get().nodes.map((n) => ({
            ...n,
            data: {
              ...n.data,
              securityGroupIds: (n.data.securityGroupIds || []).filter((id) => id !== sgId),
            },
          })),
        }),

      loadTemplate: (templateKey) => {
        if (templateKey === 'blank') {
          get().clearCanvas();
          return;
        }
        if (templateKey !== 'three-tier' && templateKey !== 'serverless-event') return;
        const template = templateKey === 'three-tier' ? THREE_TIER_TEMPLATE : SERVERLESS_EVENT_TEMPLATE;
        set({
          projectName: templateKey === 'three-tier' ? 'Production 3-Tier AWS Architecture' : 'Serverless Event API',
          nodes: structuredClone(template.nodes),
          edges: structuredClone(template.edges),
          securityGroups: templateKey === 'three-tier' ? structuredClone(DEFAULT_SGS) : [],
          viewport: undefined,
          selectedNodeId: null,
          selectedEdgeId: null,
          pendingLayoutNonce: 0,
        });
        const instance = get().reactFlowInstance;
        if (instance) {
          requestAnimationFrame(() => {
            void instance.fitView({ duration: 400, padding: 0.18 });
          });
        }
      },

      clearCanvas: () => {
        set({
          projectName: BLANK_PROJECT_NAME,
          nodes: [],
          edges: [],
          securityGroups: [],
          viewport: undefined,
          selectedNodeId: null,
          selectedEdgeId: null,
          pendingLayoutNonce: 0,
        });
      },

      loadScenario: (scenario) => {
        const fresh = structuredClone(scenario);
        const laidOut = layoutChallengeGraph(fresh.nodes);
        set((state) => ({
          projectName: fresh.projectName,
          region: fresh.region ?? state.region,
          nodes: laidOut,
          edges: fresh.edges,
          securityGroups: fresh.securityGroups,
          viewport: undefined,
          selectedNodeId: null,
          selectedEdgeId: null,
          // Trigger a measured-layout settle + single fitView in the canvas.
          pendingLayoutNonce: state.pendingLayoutNonce + 1,
        }));
      },

      importProject: (project) => {
        const viewport = project.architecture.viewport;
        set({
          projectName: project.metadata.projectName,
          region: project.metadata.region,
          nodes: project.architecture.nodes,
          edges: project.architecture.edges,
          securityGroups: project.architecture.securityGroups,
          viewport,
          selectedNodeId: null,
          selectedEdgeId: null,
        });

        // Restore the camera after the imported nodes mount. Only fall back to
        // fitView when the source project did not carry an exact viewport.
        const reactFlowInstance = get().reactFlowInstance;
        if (!reactFlowInstance) return;
        requestAnimationFrame(() => {
          if (viewport) {
            void reactFlowInstance.setViewport(viewport);
          } else {
            void reactFlowInstance.fitView({ duration: 400, padding: 0.18 });
          }
        });
      },

      applyLayoutAndFit: (nonce) => {
        const { pendingLayoutNonce, reactFlowInstance } = get();
        if (!nonce || nonce !== pendingLayoutNonce || !reactFlowInstance) return;

        // Use measured nodes from React Flow when available so container sizing
        // respects real service-node dimensions.
        const measuredNodes = reactFlowInstance.getNodes() as AppNode[];
        const sourceNodes = measuredNodes.length > 0 ? measuredNodes : get().nodes;
        const laidOut = layoutChallengeGraph(sourceNodes);

        set({ nodes: laidOut, pendingLayoutNonce: 0 });

        // Wait one frame so React Flow commits the laid-out nodes before fitting.
        requestAnimationFrame(() => {
          void reactFlowInstance.fitView({ duration: 450, padding: 0.18 });
        });
      },

      getTotalMonthlyCost: () => {
        const { nodes, region, prices } = get();
        const rates = getRegionRates(region, prices);
        return nodes.reduce((sum, node) => {
          return sum + getNodeCostEstimate(node, nodes, rates).monthly;
        }, 0);
      },
    }),
    {
      name: ARCH_SESSION_STORAGE_KEY,
      storage: createJSONStorage(() => sessionStorage),
      // Pricing is reloaded from the synced file on every startup; never persist it.
      partialize: (state) => ({
        projectName: state.projectName,
        region: state.region,
        nodes: state.nodes,
        edges: state.edges,
        securityGroups: state.securityGroups,
        viewport: state.viewport,
        selectedNodeId: state.selectedNodeId,
        selectedEdgeId: state.selectedEdgeId,
      }),
    }
  )
);
