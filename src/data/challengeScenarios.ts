import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_03_ID = 'saa-03-event-driven-decoupling';

export const CHALLENGE_03_METADATA = {
  id: CHALLENGE_03_ID,
  title: 'Traffic Spike Meltdown: Decouple Synchronous Ingestion',
  domain: 'Design Resilient Architectures (Domain 1) & Design High-Performing Architectures (Domain 3)',
  difficulty: 'Intermediate',
  estimatedTime: '15–20 mins',
  sourcePattern:
    'Inspired by AWS decoupled event-driven & fan-out labs (replacing brittle synchronous request/response chains and coupled workers with Amazon SNS/SQS buffering, visibility timeout tuning, and Dead-Letter Queues).',
} as const;

export const CHALLENGE_03_WORKER_IDS = [
  'inventory-lock-worker',
  'invoice-pdf-worker',
  'analytics-stream-worker',
] as const;

export const CHALLENGE_03_SYMPTOMS = [
  {
    title: 'Synchronous Latency Coupling',
    description:
      'User checkout requests block until slow downstream tasks (such as PDF generation) finish, causing timeouts during spikes.',
  },
  {
    title: 'Retry Stampedes',
    description:
      'Timed-out clients retry orders, multiplying load on already saturated workers and databases.',
  },
  {
    title: 'No Burst Buffering',
    description:
      'Traffic spikes hit workers directly at full speed instead of queuing smoothly for independent consumer scaling.',
  },
  {
    title: 'Poison-Pill & Repeated Failure Loops',
    description:
      'Malformed or failing events lack a Dead-Letter Queue (`maxReceiveCount` redrive policy) to quarantine bad messages after retry limits.',
  },
  {
    title: 'Visibility Timeout Misalignment Risk',
    description:
      "If a consumer's visibility timeout is shorter than processing time (or not tuned relative to worker timeout), messages become visible again mid-processing and cause duplicate work.",
  },
] as const;

export const CHALLENGE_03_HINTS = [
  {
    tier: 1,
    title: 'Decouple ingestion and fan out with SNS + SQS',
    body:
      'Mark "order-api" asynchronous, publish to an Amazon SNS topic, and remove its direct calls to the three workers. Give each worker a dedicated Amazon SQS queue subscribed to that topic so a slow PDF job cannot block inventory or analytics.',
  },
  {
    tier: 2,
    title: 'Add a DLQ and redrive policy to every queue',
    body:
      'Create a separate Dead-Letter Queue for each primary queue and connect it with a Redrive relationship. Set `maxReceiveCount` between 1 and 10 (3–5 is typical) so repeatedly failing messages are quarantined instead of looping forever.',
  },
  {
    tier: 3,
    title: 'Tune visibility timeouts and remove sync calls',
    body:
      'Set each queue\'s `visibilityTimeoutSec` greater than or equal to its connected worker\'s `avgProcessingSec` (at least 2× the processing time is a safer production margin). Delete every remaining direct edge from "order-api" to a worker.',
  },
] as const;

export const CHALLENGE_03_TARGET_REQUIREMENTS = [
  {
    title: 'Asynchronous ingestion & fan-out',
    body:
      '"order-api" publishes events asynchronously to the "order-events-topic" Amazon SNS topic instead of synchronously calling downstream workers.',
  },
  {
    title: 'Per-consumer SQS buffering',
    body:
      'Each worker is fed by its own dedicated SQS queue subscribed to the topic, so each consumer scales and fails independently.',
  },
  {
    title: 'Visibility timeout & DLQ resilience',
    body:
      'Every queue has a visibility timeout that safely exceeds worker processing time and a distinct DLQ with a 1–10 `maxReceiveCount` redrive threshold.',
  },
] as const;

const apiConfig = {
  ...AWS_CATALOG.api.defaultConfig,
  avgLatencyMs: 250,
  synchronous: true,
};

const workerNode = (
  id: string,
  label: string,
  position: { x: number; y: number },
  avgProcessingSec: number
): AppNode => ({
  id,
  type: 'serviceNode',
  position,
  data: {
    label,
    serviceType: 'worker',
    config: {
      ...AWS_CATALOG.worker.defaultConfig,
      avgProcessingSec,
      synchronous: true,
    },
    securityGroupIds: [],
  },
});

const syncEdge = (id: string, target: string): AppEdge => ({
  id,
  source: 'order-api',
  target,
  type: 'smoothstep',
  animated: true,
  data: {
    protocol: 'HTTPS',
    port: '443',
    label: 'Synchronous call',
    relationship: 'invoke',
  },
});

export type ChallengeScenario = ChallengeScenarioGraph;

/**
 * The exact broken starting topology for Challenge 3. Every call returns fresh
 * objects so reset / repeated imports can never mutate the challenge definition.
 */
export function createChallenge03Scenario(): ChallengeScenario {
  return {
    projectName: 'OrderPulse — Traffic Spike Meltdown',
    region: 'us-east-1',
    securityGroups: [],
    nodes: [
      {
        id: 'order-api',
        type: 'serviceNode',
        position: { x: 80, y: 300 },
        data: {
          label: 'Order Ingestion API',
          serviceType: 'api',
          config: { ...apiConfig },
          securityGroupIds: [],
          notes:
            'OrderPulse checkout endpoint. It currently blocks on every downstream worker in the same request.',
        },
      },
      workerNode('inventory-lock-worker', 'Inventory Lock Worker', { x: 540, y: 80 }, 12),
      workerNode('invoice-pdf-worker', 'Invoice PDF Worker', { x: 540, y: 300 }, 25),
      workerNode('analytics-stream-worker', 'Analytics Stream Worker', { x: 540, y: 520 }, 8),
    ],
    edges: [
      syncEdge('edge-sync-inventory', 'inventory-lock-worker'),
      syncEdge('edge-sync-invoice', 'invoice-pdf-worker'),
      syncEdge('edge-sync-analytics', 'analytics-stream-worker'),
    ],
  };
}
