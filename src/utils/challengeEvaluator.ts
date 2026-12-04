import { CHALLENGE_03_ID, CHALLENGE_03_WORKER_IDS } from '../data/challengeScenarios';
import type { AppEdge, AppNode } from '../store/useArchStore';

export type ChallengeCheckId =
  | 'async-ingress-fanout'
  | 'per-consumer-queues'
  | 'dead-letter-queues'
  | 'visibility-timeout-safety';

export interface ChallengeCheck {
  id: ChallengeCheckId;
  title: string;
  passed: boolean;
  detail: string;
  issues: string[];
}

export interface ChallengeEvaluation {
  challengeId: string;
  passed: boolean;
  score: number;
  passedCount: number;
  totalChecks: number;
  checks: ChallengeCheck[];
}

const ORDER_API_ID = 'order-api';

const finiteNumber = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

export function isSqsNode(node: AppNode | undefined): node is AppNode {
  return node?.data.serviceType === 'sqs';
}

export function isDlqNode(node: AppNode | undefined): node is AppNode {
  if (!isSqsNode(node)) return false;
  const config = node.data.config ?? {};
  const role = String(config.queueRole ?? '').toLowerCase();
  return (
    config.isDlq === true ||
    role.includes('dead') ||
    role === 'dlq' ||
    /(^|[-_\s])dlq($|[-_\s])/i.test(node.id) ||
    /dead[\s-]?letter|(^|[-_\s])dlq($|[-_\s])/i.test(node.data.label)
  );
}

export function isConsumerQueue(node: AppNode | undefined): node is AppNode {
  return isSqsNode(node) && !isDlqNode(node);
}

export function isWorkerNode(node: AppNode | undefined): node is AppNode {
  return node?.data.serviceType === 'worker';
}

function isRedriveEdge(edge: AppEdge, target: AppNode | undefined): boolean {
  if (!isDlqNode(target)) return false;
  const relationship = String(edge.data?.relationship ?? '').toLowerCase();
  const label = String(edge.data?.label ?? '').toLowerCase();
  return relationship === 'redrive' || /redrive|dead[\s-]?letter|dlq/.test(label);
}

function uniqueMessages(messages: string[]): string[] {
  return Array.from(new Set(messages));
}

function buildCheck(
  id: ChallengeCheckId,
  title: string,
  issues: string[],
  passDetail: string
): ChallengeCheck {
  const unique = uniqueMessages(issues);
  return {
    id,
    title,
    passed: unique.length === 0,
    detail: unique.length === 0 ? passDetail : unique.join(' '),
    issues: unique,
  };
}

/** SNS topics directly reachable from the ingestion API (publish targets). */
function getPublishedTopicIds(nodesById: Map<string, AppNode>, edges: AppEdge[]): Set<string> {
  const topicIds = new Set<string>();
  for (const edge of edges) {
    if (edge.source !== ORDER_API_ID) continue;
    const target = nodesById.get(edge.target);
    if (target?.data.serviceType === 'sns') topicIds.add(target.id);
  }
  return topicIds;
}

/** True when an edge joins the two nodes in either direction (SNS→SQS and SQS→worker are drawn either way). */
function linked(a: string, b: string, edges: AppEdge[]): boolean {
  return edges.some((edge) => (edge.source === a && edge.target === b) || (edge.source === b && edge.target === a));
}

function directWorkerEdges(edges: AppEdge[], workerSet: Set<string>): AppEdge[] {
  return edges.filter((edge) => edge.source === ORDER_API_ID && workerSet.has(edge.target));
}

export function checkAsyncIngressAndFanOut(nodes: AppNode[], edges: AppEdge[]): ChallengeCheck {
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const workerSet = new Set<string>(CHALLENGE_03_WORKER_IDS);
  const issues: string[] = [];
  const api = nodesById.get(ORDER_API_ID);

  if (!api) {
    issues.push('The "order-api" ingestion node is missing from the canvas.');
  } else if (api.data.config?.synchronous === true) {
    issues.push(
      'Mark "order-api" as asynchronous: its inspector still has "Synchronous request/response" enabled.'
    );
  }

  const topicIds = getPublishedTopicIds(nodesById, edges);
  if (topicIds.size === 0) {
    issues.push(
      'Connect "order-api" to an Amazon SNS topic (for example "order-events-topic") with a publish edge.'
    );
  }

  const syncCalls = directWorkerEdges(edges, workerSet);
  if (syncCalls.length > 0) {
    const targets = syncCalls
      .map((edge) => nodesById.get(edge.target)?.data.label ?? edge.target)
      .join(', ');
    issues.push(`Remove direct "order-api" → worker calls still present: ${targets}.`);
  }

  return buildCheck(
    'async-ingress-fanout',
    'order-api is asynchronous and publishes to SNS with no direct worker calls',
    issues,
    `"order-api" is asynchronous and publishes to ${topicIds.size} SNS topic${topicIds.size === 1 ? '' : 's'} with no direct worker invocations.`
  );
}

export function checkPerConsumerQueues(nodes: AppNode[], edges: AppEdge[]): ChallengeCheck {
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const issues: string[] = [];
  const publishedTopicIds = getPublishedTopicIds(nodesById, edges);
  const usedQueueIds = new Set<string>();

  if (publishedTopicIds.size === 0) {
    issues.push('No SNS topic is connected to "order-api", so no queue can subscribe to the fan-out.');
  }

  for (const workerId of CHALLENGE_03_WORKER_IDS) {
    const worker = nodesById.get(workerId);
    if (!worker) {
      issues.push(`The required worker "${workerId}" is missing.`);
      continue;
    }

    const incomingQueues = nodes.filter(
      (node): node is AppNode => isConsumerQueue(node) && linked(node.id, workerId, edges)
    );

    if (incomingQueues.length === 0) {
      issues.push(`"${worker.data.label}" has no dedicated primary SQS queue feeding it.`);
      continue;
    }

    const subscribedQueue = incomingQueues.find((queue) =>
      [...publishedTopicIds].some((topicId) => linked(queue.id, topicId, edges))
    );

    if (!subscribedQueue) {
      issues.push(
        `"${incomingQueues[0].data.label}" is not subscribed to an SNS topic published by "order-api".`
      );
      continue;
    }

    if (usedQueueIds.has(subscribedQueue.id)) {
      issues.push(
        `"${subscribedQueue.data.label}" is shared by more than one worker; give every consumer its own queue.`
      );
    } else {
      usedQueueIds.add(subscribedQueue.id);
    }
  }

  if (directWorkerEdges(edges, new Set<string>(CHALLENGE_03_WORKER_IDS)).length > 0) {
    issues.push('Direct synchronous "order-api" → worker edges must be removed; route them through SNS + SQS.');
  }

  return buildCheck(
    'per-consumer-queues',
    'Each worker has its own SQS queue subscribed to the SNS topic',
    issues,
    `All three workers are fed by distinct SQS queues subscribed to the same SNS fan-out topic (${usedQueueIds.size} dedicated queues).`
  );
}

interface RedriveResolution {
  dlqIds: string[];
  issues: string[];
}

function resolveDlqTargets(
  queue: AppNode,
  nodesById: Map<string, AppNode>,
  edges: AppEdge[]
): RedriveResolution {
  const dlqIds = new Set<string>();
  const issues: string[] = [];

  for (const edge of edges) {
    if (edge.source !== queue.id) continue;
    const target = nodesById.get(edge.target);
    if (isDlqNode(target) && isRedriveEdge(edge, target)) {
      dlqIds.add(target.id);
    }
  }

  // The inspector also exposes a dlqId selector as a convenience. It is only
  // accepted when it points at a real DLQ node on the canvas.
  const configuredDlqId = String(queue.data.config?.dlqId ?? '').trim();
  if (configuredDlqId) {
    const configuredDlq = nodesById.get(configuredDlqId);
    if (isDlqNode(configuredDlq)) {
      dlqIds.add(configuredDlq.id);
    } else {
      issues.push(
        `"${queue.data.label}" points its DLQ selector at "${configuredDlqId}", but that is not a Dead-Letter Queue node.`
      );
    }
  }

  return { dlqIds: Array.from(dlqIds), issues };
}

export function checkDeadLetterQueues(nodes: AppNode[], edges: AppEdge[]): ChallengeCheck {
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const issues: string[] = [];
  const primaryQueues = nodes.filter(isConsumerQueue);
  const claimedDlqIds = new Set<string>();

  if (primaryQueues.length === 0) {
    return buildCheck(
      'dead-letter-queues',
      'Every SQS queue has a distinct DLQ and a valid maxReceiveCount',
      ['No primary SQS queues exist yet. Add one queue per consumer before configuring redrive.'],
      ''
    );
  }

  for (const queue of primaryQueues) {
    const maxReceiveCount = finiteNumber(queue.data.config?.maxReceiveCount);
    if (maxReceiveCount === null || maxReceiveCount < 1 || maxReceiveCount > 10) {
      issues.push(
        `"${queue.data.label}" needs a maxReceiveCount between 1 and 10 (currently ${String(queue.data.config?.maxReceiveCount ?? 'unset')}).`
      );
    }

    const resolution = resolveDlqTargets(queue, nodesById, edges);
    issues.push(...resolution.issues);

    if (resolution.dlqIds.length === 0) {
      issues.push(
        `"${queue.data.label}" has no connected Dead-Letter Queue. Add a DLQ node and a Redrive relationship.`
      );
      continue;
    }

    const unavailableDlqIds = resolution.dlqIds.filter((dlqId) => claimedDlqIds.has(dlqId));
    if (unavailableDlqIds.length === resolution.dlqIds.length) {
      const label = nodesById.get(resolution.dlqIds[0])?.data.label ?? resolution.dlqIds[0];
      issues.push(
        `"${queue.data.label}" reuses "${label}", which is already the DLQ for another queue. Each primary queue needs its own distinct DLQ.`
      );
      continue;
    }

    const uniqueTarget = resolution.dlqIds.find((dlqId) => !claimedDlqIds.has(dlqId));
    if (uniqueTarget) claimedDlqIds.add(uniqueTarget);
  }

  return buildCheck(
    'dead-letter-queues',
    'Every SQS queue has a distinct DLQ and a valid maxReceiveCount',
    issues,
    `All ${primaryQueues.length} primary queue${primaryQueues.length === 1 ? '' : 's'} have a distinct DLQ and a maxReceiveCount between 1 and 10.`
  );
}

export function checkVisibilityTimeoutSafety(nodes: AppNode[], edges: AppEdge[]): ChallengeCheck {
  const issues: string[] = [];
  const primaryQueues = nodes.filter(isConsumerQueue);

  if (primaryQueues.length === 0) {
    return buildCheck(
      'visibility-timeout-safety',
      "Every queue's visibility timeout safely covers worker processing time",
      ['No primary SQS queues exist yet, so visibility timeout safety cannot be evaluated.'],
      ''
    );
  }

  for (const queue of primaryQueues) {
    const visibilityTimeoutSec = finiteNumber(queue.data.config?.visibilityTimeoutSec);
    if (visibilityTimeoutSec === null || visibilityTimeoutSec <= 0) {
      issues.push(
        `"${queue.data.label}" has no positive visibilityTimeoutSec configured. Set it above the worker processing time.`
      );
    }

    const consumers = nodes.filter(
      (node): node is AppNode => isWorkerNode(node) && linked(queue.id, node.id, edges)
    );

    if (consumers.length === 0) {
      issues.push(
        `"${queue.data.label}" has no connected worker, so its visibility timeout cannot cover any processing time.`
      );
      continue;
    }

    for (const worker of consumers) {
      const avgProcessingSec = finiteNumber(worker.data.config?.avgProcessingSec);
      if (avgProcessingSec === null || avgProcessingSec <= 0) {
        issues.push(
          `"${worker.data.label}" needs a positive avgProcessingSec so the visibility timeout can be validated.`
        );
        continue;
      }

      if (visibilityTimeoutSec !== null && visibilityTimeoutSec > 0 && visibilityTimeoutSec < avgProcessingSec) {
        issues.push(
          `"${queue.data.label}" visibilityTimeoutSec is ${visibilityTimeoutSec}s but "${worker.data.label}" can process for ${avgProcessingSec}s. Increase the timeout to at least ${avgProcessingSec}s.`
        );
      }
    }
  }

  return buildCheck(
    'visibility-timeout-safety',
    "Every queue's visibility timeout safely covers worker processing time",
    issues,
    `All ${primaryQueues.length} primary queue${primaryQueues.length === 1 ? '' : 's'} have a positive visibility timeout greater than or equal to their consumer's processing time.`
  );
}

/**
 * Deterministic, pure SAA-C03 Challenge 3 evaluator. It never mutates nodes or
 * edges and does not depend on time, randomness, or UI state.
 */
export function evaluateChallenge03(nodes: AppNode[], edges: AppEdge[]): ChallengeEvaluation {
  const checks: ChallengeCheck[] = [
    checkAsyncIngressAndFanOut(nodes, edges),
    checkPerConsumerQueues(nodes, edges),
    checkDeadLetterQueues(nodes, edges),
    checkVisibilityTimeoutSafety(nodes, edges),
  ];
  const passedCount = checks.filter((check) => check.passed).length;
  const passed = passedCount === checks.length;

  return {
    challengeId: CHALLENGE_03_ID,
    passed,
    score: passed ? 100 : Math.round((passedCount / checks.length) * 100),
    passedCount,
    totalChecks: checks.length,
    checks,
  };
}
