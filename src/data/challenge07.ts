import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_07_ID = 'saa-07-serverless-workflows-idempotency-step-functions';

export const CHALLENGE_07_METADATA = {
  id: CHALLENGE_07_ID,
  title: 'Brittle Serverless Pipeline: Fix Duplication, Routing & State Orchestration',
  domain: 'Design Resilient Architectures (Domain 1) & Design High-Performing Architectures (Domain 3)',
  difficulty: 'Intermediate-Advanced',
  estimatedTime: '20–25 mins',
  sourcePattern:
    'Inspired by AWS serverless event-driven workflows and SAA-C03 orchestration patterns: replace fragile chained Lambdas and duplicate-prone retries with Amazon EventBridge event routing, SQS buffering and DLQ, an idempotency guard, and AWS Step Functions (Standard or Express) with retry and catch error handling.',
} as const;

export const CHALLENGE_07_SYMPTOMS = [
  { title: 'Lambda-to-Lambda Synchronous Chains', text: 'ingest-order-lambda invokes downstream Lambdas sequentially in a chain, wasting compute duration while waiting and coupling their failure blast radius.' },
  { title: 'Duplicate Charge & Retry Hazards', text: 'At-least-once retries or duplicate webhook deliveries invoke charge-payment-lambda without an idempotency key or guard, risking double charges or inconsistent state transitions.' },
  { title: 'Missing Multi-Step State & Rollback/Catch Paths', text: 'Multi-step fulfillment (charge-payment → reserve-inventory → send-receipt) lacks an AWS Step Functions state machine with explicit Retry and Catch transitions.' },
  { title: 'No Event Bus Decoupling', text: 'Domain events are not routed through an Amazon EventBridge event bus and rule, so producers stay coupled to downstream workflows and consumers.' },
  { title: 'Silent Failure / No DLQ Isolation', text: 'Failed events or exhausted workflow/queue retries have no Dead-Letter Queue (order-workflow-dlq), risking dropped events or unmonitored failures.' },
] as const;

export const CHALLENGE_07_GOALS = [
  'Event routing: add an EventBridge bus connected to ingest-order-lambda, routing order events to the workflow. Remove every direct Lambda-to-Lambda link between ingest, charge, reserve and receipt.',
  'Orchestration: add a Step Functions state machine connected to the EventBridge bus and to charge-payment-lambda, reserve-inventory-lambda and send-receipt-lambda, with Retry and Catch enabled and a Workflow Type chosen (STANDARD or EXPRESS).',
  'Idempotency: enable the idempotency guard on ingest-order-lambda and charge-payment-lambda.',
  'Failure isolation: add an SQS Dead-Letter Queue connected to the workflow or event path (Step Functions or EventBridge).',
  'Keep orders-api-gw, orders-dynamodb and the domain Lambda functions.',
] as const;

export const CHALLENGE_07_HINTS = [
  { tier: 'Tier 1 · Decouple with EventBridge', text: 'Delete the Lambda → Lambda connections (ingest → charge, charge → reserve, reserve → receipt). Add an EventBridge bus and connect ingest-order-lambda to it so it publishes the order event instead of calling the next function.' },
  { tier: 'Tier 2 · Orchestrate with Step Functions', text: 'Add a Step Functions node, connect the EventBridge bus to it (the rule target), then connect it to the three domain Lambdas. Tick "Retry policy" and "Catch / fallback transitions" and choose STANDARD for a durable, auditable payment flow.' },
  { tier: 'Tier 3 · Idempotency and a DLQ', text: 'Tick "Idempotency guard" on ingest-order-lambda and charge-payment-lambda. Add an SQS queue, set its Queue Role to Dead-Letter Queue, and connect it to the Step Functions node (or the EventBridge bus) to capture failed events.' },
] as const;

export function createChallenge07Scenario(): ChallengeScenarioGraph {
  const lambda = (id: string, x: number, y: number, extra: Record<string, unknown>, notes: string): AppNode => ({
    id, type: 'serviceNode', position: { x, y },
    data: { label: id, serviceType: 'lambda', securityGroupIds: [], config: { ...AWS_CATALOG.lambda.defaultConfig, ...extra }, notes },
  });
  const nodes: AppNode[] = [
    {
      id: 'orders-api-gw', type: 'serviceNode', position: { x: 40, y: 200 },
      data: { label: 'orders-api-gw', serviceType: 'api', securityGroupIds: [], config: { ...AWS_CATALOG.api.defaultConfig, synchronous: true }, notes: 'PayFlow order webhook endpoint.' },
    },
    lambda('ingest-order-lambda', 320, 200, { idempotencyEnabled: false, timeoutSec: 15 }, 'Receives the order and synchronously calls the next Lambda in the chain.'),
    lambda('charge-payment-lambda', 620, 60, { idempotencyEnabled: false, nonIdempotentAction: true }, 'Charges the card. A retry or duplicate webhook charges again.'),
    lambda('reserve-inventory-lambda', 620, 260, { idempotencyEnabled: false }, 'Reserves stock after a successful charge.'),
    lambda('send-receipt-lambda', 620, 460, { idempotencyEnabled: true }, 'Emails the receipt.'),
    {
      id: 'orders-dynamodb', type: 'serviceNode', position: { x: 320, y: 440 },
      data: { label: 'orders-dynamodb', serviceType: 'dynamodb', securityGroupIds: [], config: { ...AWS_CATALOG.dynamodb.defaultConfig, capacityMode: 'On-Demand', billingMode: 'on-demand' }, notes: 'Orders table.' },
    },
  ];
  const edge = (id: string, source: string, target: string, label: string, relationship?: 'invoke'): AppEdge => ({
    id, source, target, type: 'smoothstep', animated: true,
    data: { protocol: 'HTTPS', port: '443', label, ...(relationship ? { relationship } : {}) },
  });
  return {
    projectName: 'PayFlow — Resilient Serverless Orders',
    region: 'us-east-1',
    nodes,
    edges: [
      edge('e-api-ingest', 'orders-api-gw', 'ingest-order-lambda', 'Order webhook'),
      edge('e-ingest-charge', 'ingest-order-lambda', 'charge-payment-lambda', 'Synchronous call', 'invoke'),
      edge('e-charge-reserve', 'charge-payment-lambda', 'reserve-inventory-lambda', 'Synchronous call', 'invoke'),
      edge('e-reserve-receipt', 'reserve-inventory-lambda', 'send-receipt-lambda', 'Synchronous call', 'invoke'),
      edge('e-ingest-db', 'ingest-order-lambda', 'orders-dynamodb', 'Write order'),
    ],
    securityGroups: [],
  };
}
