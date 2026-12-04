import type { AppEdge, AppNode } from '../store/useArchStore';
import type { SecurityGroup } from '../types/architecture';
import { evaluateChallenge01 } from '../utils/challenge01Evaluator';
import { evaluateChallenge02 } from '../utils/challengeEvaluators';
import { evaluateChallenge03 } from '../utils/challengeEvaluator';
import {
  CHALLENGE_01_GOALS,
  CHALLENGE_01_HINTS,
  CHALLENGE_01_ID,
  CHALLENGE_01_METADATA,
  CHALLENGE_01_SYMPTOMS,
  createChallenge01Scenario,
  type ChallengeScenarioGraph,
} from './challenge01';
import { CHALLENGE_SAA_02, type ChallengeEvaluation } from './challenges';
import {
  CHALLENGE_03_HINTS,
  CHALLENGE_03_METADATA,
  CHALLENGE_03_SYMPTOMS,
  CHALLENGE_03_TARGET_REQUIREMENTS,
  createChallenge03Scenario,
} from './challengeScenarios';

export interface ChallengeContext {
  nodes: AppNode[];
  edges: AppEdge[];
  securityGroups: SecurityGroup[];
}

export interface ChallengeCopyBlock {
  heading: string;
  body: string;
}

/** Content for the "Challenge Solved" review modal (only challenges that define it get one). */
export interface ChallengeSolvedReview {
  title: string;
  subtitle: string;
  comparison: Array<{ topic: string; before: string; after: string }>;
  examTraps: ChallengeCopyBlock[];
}

export interface ChallengeEntry {
  id: string;
  title: string;
  domain: string;
  difficulty: string;
  estimatedTime: string;
  sourcePattern: string;
  symptoms: Array<{ title: string; text: string }>;
  goals: string[];
  hints: Array<{ tier: string; text: string }>;
  createScenario: () => ChallengeScenarioGraph;
  evaluate: (ctx: ChallengeContext) => ChallengeEvaluation;
  /** Short explanation shown in the checklist once the challenge is solved. */
  debrief?: ChallengeCopyBlock[];
  solvedReview?: ChallengeSolvedReview;
}

const splitTitle = (text: string): { title: string; text: string } => {
  const index = text.indexOf(':');
  return index > 0 && index < 70
    ? { title: text.slice(0, index).trim(), text: text.slice(index + 1).trim() }
    : { title: 'Symptom', text };
};

const challenge01: ChallengeEntry = {
  ...CHALLENGE_01_METADATA,
  symptoms: [...CHALLENGE_01_SYMPTOMS],
  goals: [...CHALLENGE_01_GOALS],
  hints: [...CHALLENGE_01_HINTS],
  createScenario: createChallenge01Scenario,
  evaluate: ({ nodes, edges, securityGroups }) => evaluateChallenge01(nodes, edges, securityGroups),
  solvedReview: {
    title: 'Challenge Solved — Well-Architected Review Passed',
    subtitle: 'ShopStream now survives an AZ failure, absorbs flash-sale traffic and keeps its data tier off the internet.',
    comparison: [
      { topic: 'Availability', before: 'Single AZ single point of failure: one AZ event takes everything offline.', after: 'Multi-AZ HA: ALB, ASG and RDS standby span two AZs, so one AZ can fail with no outage.' },
      { topic: 'Compute & state', before: 'Stateful EC2: web app, MySQL and uploads share one instance and one EBS volume.', after: 'Stateless ASG + S3/RDS: instances are disposable; media lives in S3, data in Multi-AZ RDS.' },
      { topic: 'Network exposure', before: 'Open CIDRs: public IP with SSH and MySQL reachable from 0.0.0.0/0.', after: 'SG chaining: internet → alb-sg → app-sg → db-sg, backend tiers in private subnets.' },
      { topic: 'Elasticity', before: 'None: a flash sale can only be absorbed by resizing the one server by hand.', after: 'Auto Scaling between min 2 and max 4+ instances behind the load balancer.' },
    ],
    examTraps: [
      { heading: '"Launch a larger EC2 instance" is vertical scaling', body: 'A bigger instance is still one instance in one AZ: it removes neither the single point of failure nor the stateful-data problem, needs a stop/start outage to resize, and has a ceiling. When a question mentions outages or traffic spikes, the answer is horizontal scaling (ALB + Auto Scaling) across AZs.' },
      { heading: '"Put EC2 instances in public subnets behind an ALB" is the half-answer', body: 'Only the load balancer needs to be internet-facing. Instances with public IPs expand the attack surface and invite direct access that bypasses the ALB. The exam-correct design keeps targets in private subnets, reachable only from the ALB security group, with a NAT Gateway for outbound patching.' },
      { heading: 'Reference security groups, not CIDRs', body: 'An Auto Scaling Group changes its instance IPs constantly, so CIDR rules go stale or are opened too wide. A rule whose source is another security group (alb-sg → app-sg → db-sg) follows instances automatically and is the answer whenever a question says "only the web tier may reach the database".' },
      { heading: 'Multi-AZ RDS is for availability; read replicas are for read scaling', body: 'Multi-AZ keeps a synchronous standby in another AZ and fails over automatically (same endpoint). Read replicas are asynchronous and scale reads. "Database must survive an AZ failure" means Multi-AZ, and the instance should not be publicly accessible.' },
      { heading: 'Shared state belongs outside the instance', body: 'EBS volumes and instance store are tied to one instance (EBS to one AZ). User uploads that every instance must serve belong in Amazon S3 (regional, 11 nines), or EFS if a shared POSIX file system is required. Sessions go to ElastiCache or DynamoDB.' },
    ],
  },
};

const challenge02: ChallengeEntry = {
  id: CHALLENGE_SAA_02.id,
  title: CHALLENGE_SAA_02.title,
  domain: CHALLENGE_SAA_02.domain,
  difficulty: CHALLENGE_SAA_02.difficulty,
  estimatedTime: CHALLENGE_SAA_02.estimatedTime,
  sourcePattern: CHALLENGE_SAA_02.sourcePattern,
  symptoms: CHALLENGE_SAA_02.symptoms.map(splitTitle),
  goals: [...CHALLENGE_SAA_02.goal],
  hints: CHALLENGE_SAA_02.hints.map((hint) => ({ tier: hint.tier, text: hint.text })),
  createScenario: () => ({
    projectName: CHALLENGE_SAA_02.title,
    region: 'us-east-1',
    nodes: structuredClone(CHALLENGE_SAA_02.initialNodes),
    edges: structuredClone(CHALLENGE_SAA_02.initialEdges),
    securityGroups: structuredClone(CHALLENGE_SAA_02.initialSecurityGroups),
  }),
  evaluate: evaluateChallenge02,
  debrief: [
    { heading: 'Bidirectional hybrid DNS', body: 'On-prem forwarders send aws.corpgrid.internal queries to a Route 53 Inbound Resolver endpoint in the AWS VPC, which resolves records from the Private Hosted Zone. AWS workloads query the VPC resolver, which matches an Outbound Resolver forwarding rule for corp.corpgrid.internal and forwards to 192.168.10.50 over the peering connection.' },
    { heading: 'Stateless NACLs vs stateful SGs', body: 'NACLs evaluate each packet in each direction independently, so allow both the request port (53) and the return ephemeral range (1024-65535). Security Groups are stateful: an allowed request automatically allows its response.' },
    { heading: 'Cost trade-off', body: 'Multi-AZ Route 53 Resolver endpoints cost about $0.125/hr per ENI (2 AZs × 2 directions = 4 ENIs ≈ $365/month before query charges). That buys DNS HA across AZs and a managed hybrid DNS boundary.' },
  ],
};

const challenge03: ChallengeEntry = {
  ...CHALLENGE_03_METADATA,
  symptoms: CHALLENGE_03_SYMPTOMS.map((symptom) => ({ title: symptom.title, text: symptom.description })),
  goals: CHALLENGE_03_TARGET_REQUIREMENTS.map((req) => `${req.title}: ${req.body}`),
  hints: CHALLENGE_03_HINTS.map((hint) => ({ tier: `Tier ${hint.tier} · ${hint.title}`, text: hint.body })),
  createScenario: createChallenge03Scenario,
  debrief: [
    { heading: 'SNS + SQS fan-out isolates consumers', body: 'order-api now publishes one event to the SNS topic and returns immediately. SNS copies it into a dedicated SQS queue per consumer, so a slow invoice PDF job only grows its own queue: inventory locks and analytics keep draining at their own pace, and each consumer scales and fails independently.' },
    { heading: 'Visibility timeout + maxReceiveCount + DLQ', body: 'SQS is at-least-once. A message is hidden for the visibility timeout while a worker processes it; if the timeout is shorter than processing time it reappears mid-work and a second worker duplicates it. Keep it at or above (ideally 2x) processing time. After maxReceiveCount failed receives the redrive policy moves the message to the DLQ, so a poison pill stops looping and is kept for inspection. Because duplicates can still happen, consumers must be idempotent.' },
    { heading: 'Cost and operational benefit', body: 'A queue absorbs a flash-sale burst so workers are sized for average throughput instead of peak: you pay a few cents per million SNS/SQS requests rather than running synchronous compute 24/7 for the worst second. Queue depth also gives a natural autoscaling signal and a backlog you can replay after an outage.' },
  ],
  evaluate: ({ nodes, edges }) => {
    const evaluation = evaluateChallenge03(nodes, edges);
    return {
      passed: evaluation.passed,
      score: evaluation.score,
      checks: evaluation.checks.map((check) => ({
        id: check.id,
        label: check.title,
        passed: check.passed,
        detail: check.detail,
      })),
    };
  },
};

export const CHALLENGES: ChallengeEntry[] = [challenge01, challenge02, challenge03];

export const getChallenge = (id: string | null | undefined): ChallengeEntry | undefined =>
  CHALLENGES.find((challenge) => challenge.id === id);

export { CHALLENGE_01_ID };
