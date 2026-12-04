import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import { isDlqNode as isDlq } from './challengeEvaluator';

const isDlqNode = (n: AppNode): boolean => isDlq(n);
import { cfg } from './vpcGraph';

/** Deterministic, pure evaluator for SAA-C03 Challenge 07 (EventBridge, Step Functions, idempotency, DLQ). */

export interface Challenge07Context {
  nodes: AppNode[];
  edges: AppEdge[];
}

const INGEST = 'ingest-order-lambda';
const CHARGE = 'charge-payment-lambda';
const RESERVE = 'reserve-inventory-lambda';
const RECEIPT = 'send-receipt-lambda';
const PIPELINE = [INGEST, CHARGE, RESERVE, RECEIPT];

const byType = (nodes: AppNode[], type: string) => nodes.filter((n) => n.data.serviceType === type);
const byId = (nodes: AppNode[], id: string) => nodes.find((n) => n.id === id);

const linked = (a: AppNode | undefined, b: AppNode | undefined, edges: AppEdge[]) =>
  !!a && !!b && edges.some((e) => (e.source === a.id && e.target === b.id) || (e.source === b.id && e.target === a.id));

function result(id: string, label: string, findings: Array<[boolean, string]>): ChallengeCheck {
  return { id, label, passed: findings.every(([ok]) => ok), detail: findings.map(([ok, t]) => `${ok ? '✅' : '❌'} ${t}`).join(' ') };
}

/** Direct Lambda → Lambda links between the pipeline functions. */
const directChains = ({ nodes, edges }: Challenge07Context) =>
  edges.filter((e) => {
    const s = byId(nodes, e.source);
    const t = byId(nodes, e.target);
    return !!s && !!t && s.data.serviceType === 'lambda' && t.data.serviceType === 'lambda' && PIPELINE.includes(s.id) && PIPELINE.includes(t.id);
  });

export function checkEventBridgeRouting(ctx: Challenge07Context): ChallengeCheck {
  const { nodes, edges } = ctx;
  const label = 'EventBridge bus routes events from ingestion to the workflow, with no Lambda-to-Lambda chain left.';
  const ingest = byId(nodes, INGEST);
  const buses = byType(nodes, 'eventbridge');
  const fromIngest = buses.find((b) => linked(b, ingest, edges));
  const targets = (b: AppNode) =>
    nodes.filter((n) => n.id !== INGEST && n.id !== b.id && ['step-functions', 'sqs', 'lambda'].includes(n.data.serviceType) && !isDlqNode(n) && linked(b, n, edges));
  const chains = directChains(ctx);
  return result('eventbridge-routing', label, [
    [buses.length > 0, buses.length ? 'An EventBridge bus exists.' : 'Add an Amazon EventBridge bus.'],
    [!!fromIngest, fromIngest ? `${INGEST} publishes to ${fromIngest.id}.` : `Connect ${INGEST} to the EventBridge bus.`],
    [!!fromIngest && targets(fromIngest).length > 0, fromIngest && targets(fromIngest).length ? `The bus routes to ${targets(fromIngest).map((n) => n.id).join(', ')}.` : 'Connect the bus to a workflow or queue target (Step Functions, SQS).'],
    [chains.length === 0, chains.length ? `Direct Lambda-to-Lambda links remain: ${chains.map((e) => `${e.source} → ${e.target}`).join(', ')}.` : 'No direct Lambda-to-Lambda chain remains.'],
  ]);
}

export function checkStepFunctionsOrchestration({ nodes, edges }: Challenge07Context): ChallengeCheck {
  const label = 'Step Functions state machine with Retry and Catch orchestrates charge, inventory and receipt.';
  const machines = byType(nodes, 'step-functions');
  const buses = byType(nodes, 'eventbridge');
  const steps = [CHARGE, RESERVE, RECEIPT].map((id) => byId(nodes, id));
  const full = machines.find((m) => steps.every((s) => linked(m, s, edges)));
  const m = full ?? machines[0];
  const type = String(cfg(m).workflowType ?? '');
  return result('step-functions-orchestration', label, [
    [machines.length > 0, machines.length ? 'A Step Functions state machine exists.' : 'Add an AWS Step Functions state machine.'],
    [!!m && cfg(m).retryPolicyEnabled === true, 'Retry policy is enabled on the task states.'],
    [!!m && cfg(m).catchFallbackEnabled === true, 'Catch / fallback transitions are enabled.'],
    [type === 'STANDARD' || type === 'EXPRESS', type ? `Workflow type is ${type}.` : 'Choose a Workflow Type (STANDARD or EXPRESS).'],
    [!!full, full ? `${full.id} is connected to the payment, inventory and receipt steps.` : 'Connect the state machine to charge-payment, reserve-inventory and send-receipt Lambdas.'],
    [!!m && buses.some((b) => linked(b, m, edges)), 'The EventBridge bus triggers the state machine.'],
  ]);
}

export function checkIdempotencyGuards({ nodes }: Challenge07Context): ChallengeCheck {
  const label = 'Idempotency guard enabled on ingestion and payment so duplicates cause no repeated side effects.';
  const ingest = byId(nodes, INGEST);
  const charge = byId(nodes, CHARGE);
  return result('idempotency-guards', label, [
    [!!ingest, ingest ? `${INGEST} is present.` : `${INGEST} is missing; use Reset Challenge.`],
    [!!charge, charge ? `${CHARGE} is present.` : `${CHARGE} is missing; use Reset Challenge.`],
    [cfg(ingest).idempotencyEnabled === true, 'Ingestion has an idempotency guard (duplicate webhooks are ignored).'],
    [cfg(charge).idempotencyEnabled === true, 'Payment has an idempotency guard (a retry cannot charge twice).'],
  ]);
}

export function checkDlqAndFailureIsolation({ nodes, edges }: Challenge07Context): ChallengeCheck {
  const label = 'SQS Dead-Letter Queue connected to the workflow or event path.';
  const dlqs = nodes.filter((n) => isDlqNode(n));
  const flow = nodes.filter((n) => ['step-functions', 'eventbridge'].includes(n.data.serviceType));
  const good = dlqs.find((d) => flow.some((f) => linked(f, d, edges)));
  return result('dlq-isolation', label, [
    [dlqs.length > 0, dlqs.length ? 'A Dead-Letter Queue exists.' : 'Add an SQS queue with Queue Role "Dead-Letter Queue".'],
    [flow.length > 0, flow.length ? 'A workflow or event path exists to protect.' : 'Add the EventBridge bus and Step Functions first.'],
    [!!good, good ? `${good.id} captures failures from the workflow/event path.` : 'Connect the DLQ to the Step Functions state machine or the EventBridge bus.'],
  ]);
}

export function evaluateChallenge07(nodes: AppNode[], edges: AppEdge[]): ChallengeEvaluation {
  const ctx = { nodes, edges };
  const checks = [checkEventBridgeRouting(ctx), checkStepFunctionsOrchestration(ctx), checkIdempotencyGuards(ctx), checkDlqAndFailureIsolation(ctx)];
  const n = checks.filter((c) => c.passed).length;
  return { passed: n === checks.length, score: Math.round((n / checks.length) * 100), checks };
}

export function summarizeServerless(nodes: AppNode[], edges: AppEdge[]) {
  const ctx = { nodes, edges };
  const machines = byType(nodes, 'step-functions');
  return {
    chains: directChains(ctx).length,
    idempotent: [INGEST, CHARGE].filter((id) => cfg(byId(nodes, id)).idempotencyEnabled === true).length,
    hasBus: byType(nodes, 'eventbridge').length > 0,
    orchestrator: machines[0] ? `${cfg(machines[0]).workflowType}${cfg(machines[0]).retryPolicyEnabled && cfg(machines[0]).catchFallbackEnabled ? ' + Retry/Catch' : ''}` : 'None',
    dlqs: nodes.filter(isDlqNode).length,
  };
}
