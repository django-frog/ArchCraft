import type { AppEdge, AppNode } from '../store/useArchStore';
import type { AwsPricesFile, SecurityGroup } from '../types/architecture';
import { evaluateChallenge01, summarizeResilience } from '../utils/challenge01Evaluator';
import { evaluateChallenge04 } from '../utils/challenge04Evaluator';
import { evaluateChallenge14, summarizeIam } from '../utils/challenge14Evaluator';
import {
  CHALLENGE_14_GOALS,
  CHALLENGE_14_HINTS,
  CHALLENGE_14_METADATA,
  CHALLENGE_14_SYMPTOMS,
  createChallenge14Scenario,
} from './challenge14';
import { evaluateChallenge15, summarizeVpc } from '../utils/challenge15Evaluator';
import {
  CHALLENGE_15_GOALS,
  CHALLENGE_15_HINTS,
  CHALLENGE_15_METADATA,
  CHALLENGE_15_SYMPTOMS,
  createChallenge15Scenario,
} from './challenge15';
import { evaluateChallenge16, summarizeElasticity } from '../utils/challenge16Evaluator';
import {
  CHALLENGE_16_GOALS,
  CHALLENGE_16_HINTS,
  CHALLENGE_16_METADATA,
  CHALLENGE_16_SYMPTOMS,
  createChallenge16Scenario,
} from './challenge16';
import { evaluateChallenge17, summarizeSecurity } from '../utils/challenge17Evaluator';
import {
  CHALLENGE_17_GOALS,
  CHALLENGE_17_HINTS,
  CHALLENGE_17_METADATA,
  CHALLENGE_17_SYMPTOMS,
  createChallenge17Scenario,
} from './challenge17';
import { evaluateChallenge18, summarizeAi } from '../utils/challenge18Evaluator';
import {
  CHALLENGE_18_GOALS,
  CHALLENGE_18_HINTS,
  CHALLENGE_18_METADATA,
  CHALLENGE_18_SYMPTOMS,
  createChallenge18Scenario,
} from './challenge18';
import { evaluateChallenge13, summarizeS3 } from '../utils/challenge13Evaluator';
import { evaluateChallenge12, summarizeStorage } from '../utils/challenge12Evaluator';
import { evaluateChallenge11, meterChallenge11, summarizePacketPath } from '../utils/challenge11Evaluator';
import { evaluateChallenge10, meterChallenge10, summarizeRightSizing } from '../utils/challenge10Evaluator';
import { evaluateChallenge09, summarizeResidency } from '../utils/challenge09Evaluator';
import { evaluateChallenge08, summarizeOps } from '../utils/challenge08Evaluator';
import { evaluateChallenge07, summarizeServerless } from '../utils/challenge07Evaluator';
import { evaluateChallenge06 } from '../utils/challenge06Evaluator';
import { evaluateChallenge05, summarizeSecurityPosture } from '../utils/challenge05Evaluator';
import { formatUsd, priceOfOneNatGateway } from '../utils/challengeCost';
import { analyzeNatTraffic } from '../utils/natTraffic';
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
import {
  CHALLENGE_04_GOALS,
  CHALLENGE_04_HINTS,
  CHALLENGE_04_METADATA,
  CHALLENGE_04_SYMPTOMS,
  createChallenge04Scenario,
} from './challenge04';
import {
  CHALLENGE_05_GOALS,
  CHALLENGE_05_HINTS,
  CHALLENGE_05_METADATA,
  CHALLENGE_05_SYMPTOMS,
  createChallenge05Scenario,
} from './challenge05';
import {
  CHALLENGE_06_GOALS,
  CHALLENGE_06_HINTS,
  CHALLENGE_06_METADATA,
  CHALLENGE_06_SYMPTOMS,
  createChallenge06Scenario,
} from './challenge06';
import {
  CHALLENGE_07_GOALS,
  CHALLENGE_07_HINTS,
  CHALLENGE_07_METADATA,
  CHALLENGE_07_SYMPTOMS,
  createChallenge07Scenario,
} from './challenge07';
import {
  CHALLENGE_08_GOALS,
  CHALLENGE_08_HINTS,
  CHALLENGE_08_METADATA,
  CHALLENGE_08_SYMPTOMS,
  createChallenge08Scenario,
} from './challenge08';
import {
  CHALLENGE_13_GOALS,
  CHALLENGE_13_HINTS,
  CHALLENGE_13_METADATA,
  CHALLENGE_13_SYMPTOMS,
  createChallenge13Scenario,
} from './challenge13';
import {
  CHALLENGE_12_GOALS,
  CHALLENGE_12_HINTS,
  CHALLENGE_12_METADATA,
  CHALLENGE_12_SYMPTOMS,
  createChallenge12Scenario,
} from './challenge12';
import {
  CHALLENGE_11_GOALS,
  CHALLENGE_11_HINTS,
  CHALLENGE_11_METADATA,
  CHALLENGE_11_SYMPTOMS,
  createChallenge11Scenario,
  createChallenge11SecurityGroups,
} from './challenge11';
import {
  CHALLENGE_10_GOALS,
  CHALLENGE_10_HINTS,
  CHALLENGE_10_METADATA,
  CHALLENGE_10_SYMPTOMS,
  createChallenge10Scenario,
} from './challenge10';
import {
  CHALLENGE_09_GOALS,
  CHALLENGE_09_HINTS,
  CHALLENGE_09_METADATA,
  CHALLENGE_09_START_REGION,
  CHALLENGE_09_SYMPTOMS,
  createChallenge09Scenario,
} from './challenge09';
import { CHALLENGE_BRIEFINGS, type ChallengeBriefing } from './challengeBriefings';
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
  /** The region currently selected in the toolbar. */
  region: string;
  /** Loaded AWS price file, or null when the built-in rates apply. */
  prices: AwsPricesFile | null;
}

export interface ChallengeMeterItem {
  label: string;
  value: string;
  detail?: string;
  tone: 'ok' | 'warn' | 'bad';
}

export interface ChallengeCopyBlock {
  heading: string;
  body: string;
}

/** Content for the "Challenge Solved" review modal (only challenges that define it get one). */
export interface ChallengeGraphPair {
  before: { nodes: AppNode[]; edges: AppEdge[] };
  after: { nodes: AppNode[]; edges: AppEdge[] };
  region: string;
  prices: AwsPricesFile | null;
}

export interface ChallengeSolvedReview {
  title: string;
  subtitle: string;
  comparison: Array<{ topic: string; before: string; after: string }>;
  /** Heading of the final debrief section. */
  debriefHeading?: string;
  examTraps: ChallengeCopyBlock[];
  columns?: { before: string; after: string };
  metricsTitle: string;
  /** Rows of [label, before, after] plus short callouts, computed from the learner's graph. */
  metrics: (graphs: ChallengeGraphPair) => { rows: Array<[string, string, string]>; notes: string[] };
  /** One-sentence reading of the monthly cost change. */
  costNarrative: (beforeTotal: number, afterTotal: number) => string;
}

/** Which collection a challenge belongs to in the picker. */
export type ChallengeTrack = 'case-study' | 'daily';

export const CHALLENGE_TRACKS: Array<{ key: ChallengeTrack; label: string; blurb: string }> = [
  { key: 'case-study', label: 'Case Studies', blurb: 'Long, multi-fault architectures modelled on SAA-C03 exam scenarios. Plan on 15–20 minutes each.' },
  { key: 'daily', label: 'Daily Practice', blurb: 'Short, focused fixes for situations you meet in everyday cloud work: one idea per challenge, about 10–20 minutes.' },
];

export interface ChallengeEntry {
  id: string;
  /** Collection this challenge is listed under. */
  track: ChallengeTrack;
  /** Plain-language mission briefing shown first. */
  briefing?: ChallengeBriefing;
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
  /** Optional live readouts (for example cost and SLA) shown above the checklist. */
  meter?: (ctx: ChallengeContext) => ChallengeMeterItem[];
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
  track: 'case-study',
  ...CHALLENGE_01_METADATA,
  symptoms: [...CHALLENGE_01_SYMPTOMS],
  goals: [...CHALLENGE_01_GOALS],
  hints: [...CHALLENGE_01_HINTS],
  createScenario: createChallenge01Scenario,
  evaluate: ({ nodes, edges, securityGroups }) => evaluateChallenge01(nodes, edges, securityGroups),
  solvedReview: {
    title: 'Challenge Solved — Well-Architected Review Passed',
    subtitle: 'ShopStream now survives an AZ failure, absorbs flash-sale traffic and keeps its data tier off the internet.',
    debriefHeading: 'SAA-C03 exam trap debrief',
    columns: { before: 'Fragile', after: 'Resilient' },
    metricsTitle: 'Resilience posture',
    metrics: ({ before, after, region, prices }) => {
      const rb = summarizeResilience(before.nodes, before.edges);
      const ra = summarizeResilience(after.nodes, after.edges);
      const notes: string[] = [];
      if (ra.natGateways === 0) {
        notes.push(`Your design has no NAT Gateway. If private instances need OS/package updates, add one per AZ: about ${formatUsd(priceOfOneNatGateway(region, prices).monthly)}/mo each (hourly + 100 GB processed).`);
      }
      return {
        rows: [
          ['Availability Zones in use', String(rb.azCount), String(ra.azCount)],
          ['Minimum running app instances', String(rb.computeMinimum), String(ra.computeMinimum)],
          ['Instances with public IPs / in public subnets', String(rb.publicInstances), String(ra.publicInstances)],
          ['Database failover', rb.databaseMultiAz === null ? 'Local MySQL on EC2 (none)' : rb.databaseMultiAz ? 'Multi-AZ' : 'Single-AZ', ra.databaseMultiAz ? 'Multi-AZ automatic' : 'Single-AZ'],
        ],
        notes,
      };
    },
    costNarrative: (b, a) =>
      `Resilience costs ${a >= b ? '+' : '−'}${formatUsd(Math.abs(a - b))}/mo (${b > 0 ? `${(a / b).toFixed(1)}×` : 'n/a'}) for the Multi-AZ RDS standby, ALB and extra instances.`,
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
  track: 'case-study',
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
  track: 'case-study',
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

const natGb = (nodes: AppNode[]) => {
  const all = [...analyzeNatTraffic(nodes).values()];
  return { processed: all.reduce((s, t) => s + t.processedGb, 0), crossAz: all.reduce((s, t) => s + t.crossAzGb, 0) };
};
const gb = (value: number) => `${Math.round(value).toLocaleString('en-US')} GB`;

const challenge04: ChallengeEntry = {
  track: 'case-study',
  ...CHALLENGE_04_METADATA,
  symptoms: [...CHALLENGE_04_SYMPTOMS],
  goals: [...CHALLENGE_04_GOALS],
  hints: [...CHALLENGE_04_HINTS],
  createScenario: createChallenge04Scenario,
  evaluate: ({ nodes, edges }) => evaluateChallenge04(nodes, edges),
  debrief: [
    { heading: 'Gateway endpoints are free', body: 'S3 and DynamoDB Gateway VPC Endpoints have no hourly charge and no data-processing charge, while a NAT Gateway bills about $0.045/hr plus $0.045 per GB processed, and an Interface endpoint bills per AZ-hour plus per GB. Moving 80 TB/mo of S3 and DynamoDB traffic onto endpoints removes it from the NAT bill entirely.' },
    { heading: 'Route tables and prefix lists', body: 'A Gateway endpoint adds a route to each associated route table: destination is the AWS-managed prefix list for the service, target is the endpoint. That route is more specific than 0.0.0.0/0, so it wins by longest-prefix match and traffic stays on the AWS network with no application or DNS changes. Subnets whose route table is not associated keep using the NAT.' },
    { heading: 'One NAT vs one per AZ', body: 'A single NAT Gateway is cheapest but is one AZ failure domain and charges cross-AZ transfer ($0.01/GB each direction) for workloads in other AZs. One NAT per AZ, each private route table pointing at its own AZ, is the highly available answer and removes cross-AZ NAT traffic, at the price of another hourly NAT. Offload S3/DynamoDB to Gateway endpoints first: it shrinks the traffic that either design has to pay for.' },
  ],
  solvedReview: {
    title: 'Challenge Solved — NAT Bill Optimised',
    subtitle: 'DataPulse now pays NAT fees only for real internet traffic, and its S3 and DynamoDB traffic stays on the AWS backbone for free.',
    debriefHeading: 'SAA-C03 cost-optimisation debrief',
    columns: { before: 'Before', after: 'After' },
    metricsTitle: 'NAT traffic & networking',
    comparison: [
      { topic: 'S3 & DynamoDB path', before: 'All 80,000 GB/mo hairpins through the NAT Gateway at $0.045/GB.', after: 'Gateway endpoints on both private route tables: $0 hourly, $0 per GB.' },
      { topic: 'Cross-AZ transfer', before: 'us-east-1b workloads cross to a NAT in us-east-1a ($0.01/GB each way).', after: 'Either a NAT per AZ (no cross-AZ hop) or the trade-off is explicitly accepted.' },
      { topic: 'Route tables', before: 'Only 0.0.0.0/0 → NAT in the private tables.', after: 'Prefix-list routes for S3 and DynamoDB win by longest-prefix match.' },
      { topic: 'Availability', before: 'One NAT in one AZ is the outbound failure domain for both AZs.', after: 'A conscious choice: NAT per AZ for HA, or a single NAT for cost with the risk acknowledged.' },
    ],
    examTraps: [
      { heading: 'Gateway vs Interface endpoints', body: 'Only S3 and DynamoDB offer Gateway endpoints (free, route-table based, in-region, not reachable from on-premises or peered VPCs). Every other service uses an Interface endpoint (PrivateLink): ENIs in your subnets that bill per AZ-hour and per GB. "Lowest cost private access to S3" is a Gateway endpoint.' },
      { heading: 'Why the NAT bill was so large', body: 'NAT Gateways charge per GB processed regardless of destination, so AWS-internal traffic to S3/DynamoDB paid the same rate as internet traffic. The fix is routing, not a bigger or smaller NAT.' },
      { heading: 'Cost vs high availability', body: 'A question that says "highly available" or "survive an AZ failure" wants a NAT Gateway per AZ with per-AZ route tables. A question that stresses lowest cost and tolerates risk accepts a single NAT. Cross-AZ data transfer is the hidden cost of the single-NAT design.' },
    ],
    metrics: ({ before, after }) => {
      const b = natGb(before.nodes);
      const a = natGb(after.nodes);
      const count = (nodes: AppNode[], type: string) => nodes.filter((n) => n.data.serviceType === type).length;
      return {
        rows: [
          ['Traffic processed by NAT', gb(b.processed), gb(a.processed)],
          ['Of which crosses an AZ', gb(b.crossAz), gb(a.crossAz)],
          ['NAT Gateways', String(count(before.nodes, 'nat-gateway')), String(count(after.nodes, 'nat-gateway'))],
          ['VPC endpoints', String(count(before.nodes, 'vpce')), String(count(after.nodes, 'vpce'))],
        ],
        notes: [],
      };
    },
    costNarrative: (b, a) =>
      a <= b
        ? `Monthly spend falls by ${formatUsd(b - a)} (${b > 0 ? Math.round(((b - a) / b) * 100) : 0}%). The NAT Gateway line is the saving; S3 and DynamoDB service charges are unchanged.`
        : `Monthly spend changed by +${formatUsd(a - b)}.`,
  },
};

const challenge05: ChallengeEntry = {
  track: 'case-study',
  ...CHALLENGE_05_METADATA,
  symptoms: [...CHALLENGE_05_SYMPTOMS],
  goals: [...CHALLENGE_05_GOALS],
  hints: [...CHALLENGE_05_HINTS],
  createScenario: createChallenge05Scenario,
  evaluate: ({ nodes, edges }) => evaluateChallenge05(nodes, edges),
  debrief: [
    { heading: 'User Pools vs Identity Pools', body: 'A Cognito User Pool is a user directory that authenticates people (password, MFA, social/OIDC/SAML) and returns JWTs. A Cognito Identity Pool takes a token from a User Pool or another IdP and authorises: it calls STS AssumeRoleWithWebIdentity and returns short-lived AWS credentials for an IAM role. "Sign users in" is a User Pool; "give users direct, temporary access to S3/DynamoDB" is an Identity Pool.' },
    { heading: 'OAC + Block Public Access + WAF', body: 'With Block Public Access on and a bucket policy that only trusts the CloudFront distribution (Origin Access Control, which replaces the legacy OAI), nobody can bypass the CDN and hit S3 directly. AWS WAF on the distribution inspects every request at the edge for SQL injection, XSS, bad bots and rate floods, and CloudFront terminates TLS and absorbs volumetric traffic with Shield Standard.' },
    { heading: 'Secrets Manager over hardcoding or Parameter Store', body: 'Secrets Manager stores the credential encrypted with KMS, hands it to the instance through its IAM role at runtime, and has built-in automatic rotation for RDS (a managed Lambda changes the password in both the secret and the database). Systems Manager Parameter Store can hold secrets too but has no native rotation, which is why "automatic rotation" in an exam question points to Secrets Manager.' },
  ],
  solvedReview: {
    title: 'Challenge Solved — Zero-Trust Review Passed',
    subtitle: 'MediaVault now uses federated temporary credentials, a protected edge, a private origin, and encrypted, rotated secrets.',
    debriefHeading: 'SAA-C03 security debrief',
    columns: { before: 'Before', after: 'After' },
    metricsTitle: 'Security posture',
    comparison: [
      { topic: 'Identity', before: 'Static AKIA… keys with AdministratorAccess shipped to the client and server.', after: 'Cognito Identity Pool + STS: short-lived credentials for scoped roles; EC2 uses an instance profile.' },
      { topic: 'Edge & origin', before: 'Public API on HTTP 80 and a public-read S3 bucket, no TLS edge, no WAF.', after: 'CloudFront with HTTPS and OAC plus AWS WAF in front; bucket private with Block Public Access.' },
      { topic: 'Secrets', before: 'DB password in plaintext application config.', after: 'Secrets Manager with automatic rotation, read through the instance role.' },
      { topic: 'Data at rest', before: 'S3 and RDS unencrypted.', after: 'Customer managed KMS key encrypts S3 (SSE-KMS) and RDS.' },
    ],
    examTraps: [
      { heading: 'User Pool or Identity Pool?', body: 'Authentication (who are you, JWT) is the User Pool. Authorization to AWS resources (temporary STS credentials for an IAM role) is the Identity Pool. Mobile app needs to upload straight to S3: User Pool for sign-in plus Identity Pool for credentials.' },
      { heading: 'Never ship IAM user keys', body: 'Any question that embeds access keys in an app, an AMI or source control is wrong. The fixes are IAM roles (instance profiles for EC2) and web identity federation for end users.' },
      { heading: 'OAC, not a public bucket', body: 'To serve private S3 content through a CDN, use CloudFront with Origin Access Control and a bucket policy trusting only that distribution, with Block Public Access on. OAI is the legacy predecessor. Signed URLs or cookies handle per-user authorisation.' },
      { heading: 'Rotation points to Secrets Manager', body: 'Automatic credential rotation with native RDS support is Secrets Manager. Parameter Store is cheaper for plain configuration but does not rotate on its own.' },
    ],
    metrics: ({ before, after }) => {
      const b = summarizeSecurityPosture(before.nodes, before.edges);
      const a = summarizeSecurityPosture(after.nodes, after.edges);
      return {
        rows: [
          ['IAM users with static access keys', String(b.staticKeyUsers), String(a.staticKeyUsers)],
          ['Admin-level principals', String(b.adminPrincipals), String(a.adminPrincipals)],
          ['Publicly readable buckets', String(b.publicBuckets), String(a.publicBuckets)],
          ['Unencrypted data stores', String(b.unencryptedStores), String(a.unencryptedStores)],
          ['Hardcoded DB credentials', String(b.hardcodedSecrets), String(a.hardcodedSecrets)],
          ['Directly exposed origins', String(b.exposedOrigins), String(a.exposedOrigins)],
          ['Federated temporary credentials', b.federated ? 'Yes' : 'No', a.federated ? 'Yes' : 'No'],
        ],
        notes: [],
      };
    },
    costNarrative: (b, a) =>
      `Zero-trust adds ${a >= b ? '+' : '−'}${formatUsd(Math.abs(a - b))}/mo (WAF Web ACL and rules, KMS key, Secrets Manager, CloudFront). Cognito, IAM roles and STS credentials are free at this scale.`,
  },
};

const challenge06: ChallengeEntry = {
  track: 'case-study',
  ...CHALLENGE_06_METADATA,
  symptoms: [...CHALLENGE_06_SYMPTOMS],
  goals: [...CHALLENGE_06_GOALS],
  hints: [...CHALLENGE_06_HINTS],
  createScenario: createChallenge06Scenario,
  evaluate: ({ nodes, edges }) => evaluateChallenge06(nodes, edges),
  debrief: [
    { heading: 'Caching and read replicas offload reads', body: 'ElastiCache serves repeated hot-key reads and session state from memory in sub-millisecond time, so most of the 85% read share never reaches the database. Aurora replicas (up to 15, sharing one storage volume) scale the remaining reads and double as failover targets. All writes still go to the single writer, so write consistency is preserved.' },
    { heading: 'DMS Full Load + CDC minimises downtime', body: 'Full Load bulk-copies existing rows while the source stays online; CDC reads the source binary log and replays changes on the target until the lag is near zero. Cutover is then a short write pause, a final catch-up and a connection-string switch, minutes instead of the hours an offline snapshot-and-restore needs.' },
    { heading: 'Trade-offs to remember', body: 'Cached data can be stale until the TTL expires or you invalidate it. Read replicas are asynchronous, so reads can lag the writer (eventual consistency); read-your-writes paths should hit the writer. Size the DMS instance for the full-load burst (CPU, memory, storage) and downsize for steady-state CDC; a bigger database instance never fixes a cacheable read workload.' },
  ],
  solvedReview: {
    title: 'Challenge Solved — Read Scaling & Zero-Downtime Cutover',
    subtitle: 'CatalogPulse now serves hot reads from cache, scales reads on Aurora and migrates with Full Load + CDC.',
    debriefHeading: 'SAA-C03 performance & migration debrief',
    columns: { before: 'Before', after: 'After' },
    metricsTitle: 'Read path & migration',
    comparison: [
      { topic: 'Read path', before: 'Every read and session lookup hits one MySQL instance at 92% CPU.', after: 'Redis absorbs hot reads; Aurora replicas serve the rest.' },
      { topic: 'Availability', before: 'Single instance, no replicas, no failover.', after: 'Multi-AZ cache and Aurora with replicas and automatic failover.' },
      { topic: 'Migration', before: 'Offline dump-and-load with hours of write downtime.', after: 'DMS Full Load + CDC keeps the target in sync until a short cutover.' },
      { topic: 'Scaling', before: 'Only bigger hardware (vertical).', after: 'Caching and read replicas scale horizontally.' },
    ],
    examTraps: [
      { heading: 'Bigger instance vs cache', body: 'A larger DB instance is vertical scaling and still hits the same bottleneck. Repeated reads are the textbook case for ElastiCache; read replicas are the answer for the reads that cannot be cached.' },
      { heading: 'Redis vs Memcached', body: 'Redis/Valkey supports replication, Multi-AZ failover, persistence and rich data types, so it fits sessions. Memcached is multi-threaded and simple but has no replication or failover.' },
      { heading: 'Multi-AZ vs read replicas', body: 'Multi-AZ is for availability (synchronous standby); read replicas are for read scaling (asynchronous). Aurora replicas do both.' },
      { heading: 'Full load alone is not enough', body: 'For minimal downtime choose DMS "full load and CDC" (use the Schema Conversion Tool first for heterogeneous engines). Full load only misses changes made during the copy.' },
    ],
    metrics: ({ before, after }) => {
      const has = (g: { nodes: AppNode[] }, t: string) => g.nodes.some((n) => n.data.serviceType === t);
      const api = (g: { nodes: AppNode[] }) => g.nodes.find((n) => n.id === 'api-fleet')?.data.config.cacheEnabled === true;
      const replicas = (g: { nodes: AppNode[] }) =>
        g.nodes.filter((n) => n.data.serviceType === 'aurora' || (n.data.serviceType === 'rds' && n.id !== 'legacy-self-managed-db'))
          .reduce((s, n) => s + Number(n.data.config.readReplicas || 0), 0);
      const yn = (v: boolean) => (v ? 'Yes' : 'No');
      return {
        rows: [
          ['Cache tier in front of DB', yn(api(before) && has(before, 'elasticache')), yn(api(after) && has(after, 'elasticache'))],
          ['Read replicas on target', String(replicas(before)), String(replicas(after))],
          ['DMS replication instance', yn(has(before, 'dms')), yn(has(after, 'dms'))],
          ['Continuous replication (CDC)', yn(before.nodes.some((n) => n.data.config.cdcEnabled === true)), yn(after.nodes.some((n) => n.data.config.cdcEnabled === true))],
        ],
        notes: [],
      };
    },
    costNarrative: (b, a) =>
      `The modernised stack costs ${a >= b ? '+' : '−'}${formatUsd(Math.abs(a - b))}/mo. The DMS instance is temporary: delete it after cutover to drop that line.`,
  },
};

const challenge07: ChallengeEntry = {
  track: 'case-study',
  ...CHALLENGE_07_METADATA,
  symptoms: [...CHALLENGE_07_SYMPTOMS],
  goals: [...CHALLENGE_07_GOALS],
  hints: [...CHALLENGE_07_HINTS],
  createScenario: createChallenge07Scenario,
  evaluate: ({ nodes, edges }) => evaluateChallenge07(nodes, edges),
  debrief: [
    { heading: 'EventBridge + Step Functions beat a Lambda chain', body: 'A synchronous chain keeps every caller billed and blocked while the next function runs, and one failure takes down the whole call stack. EventBridge routes the order event to independent consumers by rule, and Step Functions makes each step an explicit state with its own Retry and Catch, so you see exactly where an order is and can compensate for a failed step.' },
    { heading: 'Standard vs Express workflows', body: 'Standard: runs up to 1 year, exactly-once execution, history kept up to 90 days, billed per state transition: durable and auditable, the right choice for payments. Express: runs up to 5 minutes, very high start rate, at-least-once for async executions, billed by executions plus duration and memory: cheap for high-volume short work, but its steps must be idempotent.' },
    { heading: 'Idempotency keys and DLQs are mandatory', body: 'SQS, EventBridge and Lambda async invocation are all at-least-once, and clients retry. Without an idempotency key (for example the order ID stored with a conditional write in DynamoDB) a duplicate delivery charges twice. A Dead-Letter Queue catches events that exhaust their retries so poison messages are preserved and alarmed on rather than silently dropped.' },
  ],
  solvedReview: {
    title: 'Challenge Solved — Resilient Serverless Workflow',
    subtitle: 'PayFlow now routes events through EventBridge, orchestrates fulfillment in Step Functions and survives duplicates and partial failures.',
    debriefHeading: 'SAA-C03 serverless debrief',
    columns: { before: 'Brittle', after: 'Resilient' },
    metricsTitle: 'Workflow resilience',
    comparison: [
      { topic: 'Routing', before: 'ingest calls charge, charge calls reserve, reserve calls receipt synchronously.', after: 'Events flow through EventBridge to a state machine; producers know nothing about consumers.' },
      { topic: 'State & errors', before: 'No visibility or rollback when step 2 fails after step 1 charged the card.', after: 'Step Functions tracks each state with Retry and Catch transitions.' },
      { topic: 'Duplicates', before: 'A retried webhook charges the customer twice.', after: 'Idempotency guards on ingestion and payment make retries safe.' },
      { topic: 'Failures', before: 'Exhausted retries disappear silently.', after: 'A Dead-Letter Queue keeps failed events for inspection and replay.' },
    ],
    examTraps: [
      { heading: 'Standard or Express?', body: 'Long-running, auditable, exactly-once, human approval or payments: Standard. High-volume streaming/IoT ingestion, under 5 minutes, idempotent: Express.' },
      { heading: 'Step Functions vs SQS vs SNS', body: 'SQS buffers and decouples; SNS fans out; EventBridge routes by content with SaaS and schema support; Step Functions coordinates multi-step logic with state, retries and branching.' },
      { heading: 'Exactly-once is your job', body: 'Standard SQS and EventBridge deliver at least once. Make consumers idempotent (conditional writes, idempotency keys) instead of expecting the platform to deduplicate; FIFO queues dedupe only within a 5-minute window.' },
    ],
    metrics: ({ before, after }) => {
      const b = summarizeServerless(before.nodes, before.edges);
      const a = summarizeServerless(after.nodes, after.edges);
      return {
        rows: [
          ['Direct Lambda-to-Lambda calls', String(b.chains), String(a.chains)],
          ['Idempotent critical Lambdas (of 2)', String(b.idempotent), String(a.idempotent)],
          ['Event bus', b.hasBus ? 'Yes' : 'No', a.hasBus ? 'Yes' : 'No'],
          ['Orchestrator', b.orchestrator, a.orchestrator],
          ['Dead-Letter Queues', String(b.dlqs), String(a.dlqs)],
        ],
        notes: [],
      };
    },
    costNarrative: (b, a) =>
      `The new services change the monthly estimate by ${a >= b ? '+' : '−'}${formatUsd(Math.abs(a - b))}: EventBridge events, Step Functions transitions and SQS requests are priced per use, a small price for removing duplicate charges and lost orders.`,
  },
};

const challenge08: ChallengeEntry = {
  track: 'case-study',
  ...CHALLENGE_08_METADATA,
  symptoms: [...CHALLENGE_08_SYMPTOMS],
  goals: [...CHALLENGE_08_GOALS],
  hints: [...CHALLENGE_08_HINTS],
  createScenario: createChallenge08Scenario,
  evaluate: ({ nodes, edges }) => evaluateChallenge08(nodes, edges),
  debrief: [
    { heading: 'Site-to-Site VPN and when to add Direct Connect', body: 'A Site-to-Site VPN builds two IPsec tunnels (one per AWS endpoint, for HA) between your customer gateway and a Virtual Private Gateway or Transit Gateway, over the public internet. It is quick and cheap to set up, encrypted, but bandwidth is capped around 1.25 Gbps per tunnel and latency varies. Direct Connect gives a dedicated, consistent private link but is not encrypted by default and takes weeks to provision. On the exam: fast and cheap is VPN, consistent throughput is Direct Connect, and the resilient answer is Direct Connect with a VPN as backup. Use a Transit Gateway to share one VPN across many VPCs, and keep the CIDRs non-overlapping.' },
    { heading: 'Why Session Manager beats a public bastion', body: 'Session Manager opens a shell over HTTPS through the SSM service using the instance IAM role, so there is no inbound port 22, no public IP, no key pairs to rotate and no bastion to patch. Access is controlled by IAM, every session can be logged to CloudWatch Logs or S3 for audit, and with interface VPC endpoints for ssm, ssmmessages and ec2messages private instances need no internet path at all.' },
    { heading: 'CloudWatch gives proactive detection', body: 'Default EC2 metrics miss memory and disk, so the CloudWatch agent publishes custom metrics and ships application logs to CloudWatch Logs. Alarms on those metrics (CPU, disk, error count via metric filters) notify SNS or trigger automated actions before users notice, and a single log group view across both AZs replaces SSH-and-tail debugging.' },
  ],
  solvedReview: {
    title: 'Challenge Solved — Secure, Observable Hybrid Fleet',
    subtitle: 'FleetWatch now reaches on-premises over an encrypted VPN, has zero open SSH ports and alerts before incidents.',
    debriefHeading: 'SAA-C03 hybrid & operations debrief',
    columns: { before: 'Before', after: 'After' },
    metricsTitle: 'Operational posture',
    comparison: [
      { topic: 'Hybrid link', before: 'No tunnel: on-premises and the VPC cannot reach each other.', after: 'IPsec Site-to-Site VPN with routes for 172.16.0.0/16 in both private subnets.' },
      { topic: 'Remote access', before: 'Public bastion with SSH open to 0.0.0.0/0.', after: 'Session Manager through an SSM VPC endpoint: no inbound ports, no public IPs.' },
      { topic: 'Fleet management', before: 'Instances reached by hand over SSH.', after: 'Both telemetry nodes are SSM-managed with IAM roles and audit trails.' },
      { topic: 'Visibility', before: 'Manual log checking, no alarms.', after: 'CloudWatch metrics, aggregated logs and alarms on the whole fleet.' },
    ],
    examTraps: [
      { heading: 'VPN vs Direct Connect', body: 'Need it today, low cost, encrypted: Site-to-Site VPN. Need consistent high throughput or low latency: Direct Connect. Need both resilience and consistency: Direct Connect with VPN failover. Direct Connect alone is not encrypted.' },
      { heading: 'Bastion or SSM?', body: 'Any question about secure shell access without opening port 22, key management or a jump host points to Systems Manager Session Manager. For private subnets add the ssm, ssmmessages and ec2messages interface endpoints (or a NAT).' },
      { heading: 'Route propagation and overlapping CIDRs', body: 'A VPN needs routes in the subnet route tables, added by hand or by enabling route propagation from the virtual private gateway. Overlapping on-premises and VPC CIDRs cannot be routed over the VPN, so plan non-overlapping ranges up front.' },
    ],
    metrics: ({ before, after }) => {
      const b = summarizeOps(before.nodes, before.edges);
      const a = summarizeOps(after.nodes, after.edges);
      return {
        rows: [
          ['Site-to-Site VPN', b.vpn, a.vpn],
          ['Instances with SSH open to the world', String(b.sshExposed), String(a.sshExposed)],
          ['Instances with public IPs', String(b.publicInstances), String(a.publicInstances)],
          ['SSM-managed telemetry nodes (of 2)', String(b.ssm), String(a.ssm)],
          ['CloudWatch-monitored nodes (of 2)', String(b.monitored), String(a.monitored)],
          ['Alarms & log aggregation', b.observability, a.observability],
        ],
        notes: [],
      };
    },
    costNarrative: (b, a) =>
      `Hardening changes the monthly estimate by ${a >= b ? '+' : '−'}${formatUsd(Math.abs(a - b))}: the VPN connection (about $36/mo), the SSM interface endpoint and CloudWatch alarms/logs, offset by removing the bastion.`,
  },
};

const challenge09: ChallengeEntry = {
  track: 'daily',
  ...CHALLENGE_09_METADATA,
  symptoms: [...CHALLENGE_09_SYMPTOMS],
  goals: [...CHALLENGE_09_GOALS],
  hints: [...CHALLENGE_09_HINTS],
  createScenario: createChallenge09Scenario,
  evaluate: ({ nodes, region }) => evaluateChallenge09(nodes, region),
  debrief: [
    { heading: 'Regions decide where your data lives', body: 'Data never leaves a Region unless you move it, which makes the Region your main lever for data residency and latency. Pick the Region by compliance first (GDPR and national rules), then latency to users, then service availability, then price. eu-central-1 (Frankfurt) keeps data in Germany; another EU Region may still fail a "must stay in Germany" requirement.' },
    { heading: 'Availability Zones are failure domains', body: 'Each Region has at least three AZs: separate data centres with independent power, cooling and networking, connected by low-latency links. Spreading instances across two AZs means one data-centre failure removes half your capacity instead of all of it. Multi-AZ is the answer to "survive a single data centre failure"; multi-Region is for a whole-Region disaster or latency to far-away users.' },
    { heading: 'Shared Responsibility: security OF vs IN the cloud', body: 'AWS is responsible for security of the cloud: facilities, hardware, networking and the hypervisor. You are responsible for security in the cloud, and for EC2 (IaaS) that means the guest OS and its patches, applications, security groups, IAM and your data. Managed services such as RDS or Lambda move the OS and patching to AWS, but you still own your data, IAM and configuration.' },
  ],
  solvedReview: {
    title: 'Challenge Solved — Resilient, Compliant and Clear on Responsibility',
    subtitle: 'The workload now lives in Frankfurt, survives the loss of a data centre and every duty sits with the right party.',
    debriefHeading: 'Key takeaways',
    columns: { before: 'Start', after: 'Now' },
    metricsTitle: 'Compliance & resilience',
    comparison: [
      { topic: 'Data residency', before: 'Workspace in us-east-1: EU customer data would leave the EU.', after: 'eu-central-1 (Frankfurt): data stays in Germany.' },
      { topic: 'Fault isolation', before: 'One server, both subnets in one AZ: one data-centre failure is a total outage.', after: 'Servers in two AZs: one failure leaves the other serving traffic.' },
      { topic: 'OS patching', before: 'Assumed to be AWS\'s job.', after: 'Customer: you patch the guest OS on EC2.' },
      { topic: 'Physical security', before: 'Assumed to be the customer\'s job.', after: 'AWS: facilities and hardware, plus the hypervisor.' },
    ],
    examTraps: [
      { heading: 'Region vs Availability Zone', body: 'Data residency and compliance are Region decisions. High availability inside a Region is an AZ decision. A question about surviving "a data centre failure" wants Multi-AZ, not a second Region.' },
      { heading: 'Who patches what?', body: 'EC2: customer patches the OS. RDS, Lambda, DynamoDB, S3: AWS patches the underlying OS and platform. "Reduce operational overhead of OS patching" points to a managed or serverless service.' },
      { heading: 'Responsibility is shared, not transferred', body: 'Even on managed services the customer always owns data classification, IAM, encryption choices and network configuration. AWS never takes responsibility for how you configure your own resources.' },
    ],
    metrics: ({ before, after, region }) => {
      const b = summarizeResidency(before.nodes, CHALLENGE_09_START_REGION);
      const a = summarizeResidency(after.nodes, region);
      return {
        rows: [
          ['Region', b.regionName, a.regionName],
          ['Meets EU data residency', b.compliant ? 'Yes' : 'No', a.compliant ? 'Yes' : 'No'],
          ['Availability Zones with compute', String(b.azCount), String(a.azCount)],
          ['EC2 instances', String(b.instances), String(a.instances)],
          ['Responsibility settings correct', `${b.correct}/${b.total}`, `${a.correct}/${a.total}`],
        ],
        notes: [],
      };
    },
    costNarrative: (b, a) =>
      `Running a second instance and using Frankfurt pricing changes the estimate by ${a >= b ? '+' : '−'}${formatUsd(Math.abs(a - b))}/mo. That is the price of surviving a data-centre failure and meeting data-residency rules.`,
  },
};

const challenge10: ChallengeEntry = {
  track: 'daily',
  ...CHALLENGE_10_METADATA,
  symptoms: [...CHALLENGE_10_SYMPTOMS],
  goals: [...CHALLENGE_10_GOALS],
  hints: [...CHALLENGE_10_HINTS],
  createScenario: createChallenge10Scenario,
  evaluate: ({ nodes, region, prices }) => evaluateChallenge10(nodes, region, prices),
  meter: ({ nodes, region, prices }) => meterChallenge10(nodes, region, prices),
  debrief: [
    { heading: 'Pick the family by resource shape', body: 'General Purpose (M, T) balances CPU and memory for web and app tiers. Compute Optimized (C) has a high CPU-to-memory ratio for batch, encoding and HPC. Memory Optimized (R, X) has high memory per vCPU for in-memory caches and databases. Right-sizing starts with the bottleneck resource, not with the biggest instance.' },
    { heading: 'Pick the purchasing model by load shape', body: 'Reserved Instances and Savings Plans trade a 1 or 3 year commitment for a 30–70% discount, ideal for steady 24/7 baselines. Compute Savings Plans stay flexible across families, Regions and Fargate/Lambda. Spot offers up to 90% off for interruptible, stateless or checkpointed work. On-Demand is for spiky or unknown load and short-term needs.' },
    { heading: 'Spot needs fault tolerance', body: 'AWS can reclaim Spot capacity with a two minute warning. Batch jobs that checkpoint, queue workers and stateless fleets cope well. Web tiers that must stay up and in-memory stores that hold sessions do not, so the SLA protects them from Spot.' },
  ],
  solvedReview: {
    title: 'Challenge Solved — Right-Sized and Under Budget',
    subtitle: 'Each workload now runs on the family that matches its shape and the purchasing model that matches its load.',
    debriefHeading: 'Key takeaways',
    columns: { before: 'Start', after: 'Now' },
    metricsTitle: 'Cost & SLA',
    comparison: [
      { topic: 'Web Portal', before: 'Unset family, On-Demand for a 3-year steady load.', after: 'M5/T3 with a Reserved Instance or Savings Plan.' },
      { topic: 'Video Transcoder', before: 'Generic type at full On-Demand price.', after: 'C5/C6g on Spot: CPU matched and up to 90% cheaper.' },
      { topic: 'Session Store', before: 'Generic type with little memory per vCPU.', after: 'R5/R6i memory optimized, kept off Spot.' },
    ],
    examTraps: [
      { heading: 'Spot is not for everything', body: 'Questions that mention "fault tolerant", "stateless", "can be interrupted" or "flexible start time" point to Spot. Anything that must be always available, or keeps state in memory, is a trap for Spot.' },
      { heading: 'Reserved Instance vs Savings Plan', body: 'Standard Reserved Instances give the deepest discount for a fixed family and Region. Convertible RIs and Compute Savings Plans trade some discount for flexibility. "Steady-state for 1 or 3 years" means commit; "unpredictable" means On-Demand.' },
      { heading: 'Match the family letter', body: 'C = compute, R/X = memory, M/T = general, I/D = storage, P/G = GPU accelerated. The workload\'s bottleneck tells you the letter.' },
    ],
    metrics: ({ before, after, region, prices }) => {
      const b = summarizeRightSizing(before.nodes, region, prices);
      const a = summarizeRightSizing(after.nodes, region, prices);
      return {
        rows: [
          ['Web Portal', b.web, a.web],
          ['Video Transcoder', b.batch, a.batch],
          ['Session Store', b.cache, a.cache],
          ['Estimated monthly cost', formatUsd(b.total), formatUsd(a.total)],
          ['SLA', b.sla, a.sla],
        ],
        notes: [],
      };
    },
    costNarrative: (b, a) =>
      `Right-sizing and the right purchasing models change the monthly estimate by ${a >= b ? '+' : '−'}${formatUsd(Math.abs(a - b))} against the unconfigured start.`,
  },
};

const challenge11: ChallengeEntry = {
  track: 'daily',
  ...CHALLENGE_11_METADATA,
  symptoms: [...CHALLENGE_11_SYMPTOMS],
  goals: [...CHALLENGE_11_GOALS],
  hints: [...CHALLENGE_11_HINTS],
  createScenario: createChallenge11Scenario,
  evaluate: ({ nodes, securityGroups }) => evaluateChallenge11(nodes, securityGroups),
  meter: ({ nodes, securityGroups }) => meterChallenge11(nodes, securityGroups),
  debrief: [
    { heading: 'NACL rules are ordered, first match wins', body: 'A Network ACL evaluates rules from the lowest number upward and stops at the first match, allow or deny. A DENY ALL at rule 100 hides every allow numbered above it. Leave gaps (100, 110, 120) so you can insert rules later, and put narrow rules before broad ones. Anything unmatched falls to the final implicit deny.' },
    { heading: 'NACLs are stateless, Security Groups are stateful', body: 'A Security Group remembers a connection: if the request is allowed in, the reply is allowed out automatically. A NACL checks every packet in each direction on its own, so a client request on port 80 needs an inbound allow and the reply to the client\'s ephemeral port needs an outbound allow for 1024-65535.' },
    { heading: 'Where each one applies', body: 'NACLs guard the subnet boundary and support explicit DENY rules, for example blocking one abusive IP range. Security Groups guard the network interface of an instance, only allow, and can reference other Security Groups. Traffic must pass both. Silent timeouts with a correct Security Group usually mean a NACL (or a route) problem.' },
  ],
  solvedReview: {
    title: 'Challenge Solved — Packets Flow Again',
    subtitle: 'HTTP and SSH now pass the subnet NACL in both directions, and SSH is still limited to the admin address.',
    debriefHeading: 'Key takeaways',
    columns: { before: 'Broken', after: 'Fixed' },
    metricsTitle: 'Packet trace',
    comparison: [
      { topic: 'Inbound NACL', before: 'Rule 100 DENY ALL evaluated first and shadowed the allows.', after: 'Allow rules for 80 and 22 are evaluated before any deny.' },
      { topic: 'Outbound NACL', before: 'Only TCP 80 allowed, replies on ephemeral ports dropped.', after: 'TCP 1024-65535 allowed so responses can leave.' },
      { topic: 'Security Group', before: 'Correct but never reached.', after: 'Unchanged: HTTP from anywhere, SSH from 203.0.113.10/32.' },
    ],
    examTraps: [
      { heading: 'Stateless means both directions', body: 'Exam scenarios that allow port 80 in a NACL and still time out are testing the outbound ephemeral range 1024-65535. If the question says Security Group, the return path is automatic.' },
      { heading: 'Lowest number wins', body: 'A DENY at a lower rule number than the ALLOW blocks the traffic. Renumbering, not adding another allow, is the fix. Remember the default NACL allows everything while a custom NACL denies everything until you add rules.' },
      { heading: 'Only a NACL can deny', body: 'To block a specific malicious IP you need a NACL DENY rule. Security Groups cannot have deny rules.' },
    ],
    metrics: ({ before, after }) => {
      const sgs = createChallenge11SecurityGroups();
      const b = summarizePacketPath(before.nodes, sgs);
      const a = summarizePacketPath(after.nodes, sgs);
      return {
        rows: [
          ['HTTP from the internet', b.http, a.http],
          ['SSH from the admin', b.ssh, a.ssh],
          ['Inbound NACL order', b.inbound, a.inbound],
          ['Outbound return ports', b.outbound, a.outbound],
        ],
        notes: [],
      };
    },
    costNarrative: () => 'Security Groups and Network ACLs are free: this fix changes behaviour, not the bill.',
  },
};

const challenge12: ChallengeEntry = {
  track: 'daily',
  ...CHALLENGE_12_METADATA,
  symptoms: [...CHALLENGE_12_SYMPTOMS],
  goals: [...CHALLENGE_12_GOALS],
  hints: [...CHALLENGE_12_HINTS],
  createScenario: createChallenge12Scenario,
  evaluate: ({ nodes, edges }) => evaluateChallenge12(nodes, edges),
  debrief: [
    { heading: 'Three storage types, three jobs', body: 'Instance Store is physically attached, very fast and ephemeral: data is lost when the instance stops, hibernates or fails. EBS is a durable network block volume that attaches to one instance (Multi-Attach for io1/io2 aside) inside one AZ. EFS is a managed NFS file system that thousands of Linux instances across AZs mount at the same time.' },
    { heading: 'EBS is locked to an Availability Zone', body: 'A volume can only attach to an instance in its own AZ. To move data to another AZ or Region, snapshot the volume (snapshots are stored regionally in S3, incrementally) and restore a new volume from it in the target AZ. For database storage choose gp3 for most workloads or io2 for sustained high IOPS, and turn off delete on termination so the data outlives the instance.' },
    { heading: 'Shared writable storage means EFS', body: 'When several servers in different AZs must read and write the same files, EFS with a mount target in each AZ is the answer. EBS cannot be shared that way, and S3 is object storage, not a POSIX file system. For Windows file shares use FSx for Windows File Server.' },
  ],
  solvedReview: {
    title: 'Challenge Solved — Durable, Shared and Portable Storage',
    subtitle: 'Uploads are shared across AZs, the database disk survives termination and the legacy data now exists in us-east-1b.',
    debriefHeading: 'Key takeaways',
    columns: { before: 'Start', after: 'Now' },
    metricsTitle: 'Storage layout',
    comparison: [
      { topic: '/uploads', before: 'Ephemeral Instance Store on web-1 only.', after: 'EFS mounted by both servers in both AZs.' },
      { topic: 'Database disk', before: 'No persistent volume.', after: 'gp3/io2 EBS with delete on termination off.' },
      { topic: 'Cross-AZ data', before: 'Volume stuck in us-east-1a.', after: 'Snapshot restored as a new volume in us-east-1b.' },
    ],
    examTraps: [
      { heading: 'Instance Store is never durable', body: 'Even though it is fast, anything required to survive a stop, termination or hardware failure must not live only on Instance Store. Good uses are caches, buffers and replicated scratch data.' },
      { heading: 'EBS cannot span AZs', body: 'Exam answers that "attach the volume to an instance in another AZ" are wrong. Snapshot, then restore in the target AZ. Multi-Attach only works within one AZ.' },
      { heading: 'EFS vs EBS vs S3', body: 'Shared POSIX file system across AZs: EFS. Single-instance block device: EBS. Object storage and static content: S3. Words like "concurrently", "shared" and "multiple AZs" signal EFS.' },
    ],
    metrics: ({ before, after }) => {
      const b = summarizeStorage(before.nodes, before.edges);
      const a = summarizeStorage(after.nodes, after.edges);
      return {
        rows: [
          ['Shared /uploads', b.uploads, a.uploads],
          ['Database disk', b.dbDisk, a.dbDisk],
          ['EBS snapshots', b.snapshots, a.snapshots],
          ['AZs holding EBS volumes', b.azVolumes, a.azVolumes],
        ],
        notes: [],
      };
    },
    costNarrative: (b, a) =>
      `Durable storage adds ${a >= b ? '+' : '−'}${formatUsd(Math.abs(a - b))}/mo (EFS, the database volume and the snapshot) compared with the ephemeral start.`,
  },
};

const challenge13: ChallengeEntry = {
  track: 'daily',
  ...CHALLENGE_13_METADATA,
  symptoms: [...CHALLENGE_13_SYMPTOMS],
  goals: [...CHALLENGE_13_GOALS],
  hints: [...CHALLENGE_13_HINTS],
  createScenario: createChallenge13Scenario,
  evaluate: ({ nodes, region }) => evaluateChallenge13(nodes, region),
  debrief: [
    { heading: 'Public hosting is a deliberate, narrow exception', body: 'A public S3 website needs website hosting, Block Public Access relaxed on that one bucket, and a bucket policy. Grant only s3:GetObject to Principal *: allowing s3:PutObject or s3:* lets anyone on the internet upload, overwrite or delete. For production sites prefer CloudFront with Origin Access Control and keep the bucket private.' },
    { heading: 'Replication needs versioning on both sides', body: 'S3 Replication (CRR for different Regions, SRR for the same Region) copies new objects asynchronously and requires versioning on the source and destination buckets. Existing objects need S3 Batch Replication. Versioning also protects against accidental deletes: a delete only adds a delete marker, and MFA Delete can harden it further.' },
    { heading: 'Lifecycle rules automate cost optimization', body: 'Lifecycle transitions move objects down the storage classes by age: Standard to Standard-IA after at least 30 days, then Glacier tiers. Glacier Deep Archive is the cheapest class for archives read about once or twice a year, with a 180-day minimum charge and hours-long retrieval. If access patterns are unknown, Intelligent-Tiering moves objects automatically.' },
  ],
  solvedReview: {
    title: 'Challenge Solved — Hardened, Replicated and Tiered',
    subtitle: 'Public assets are read-only, audit logs are private and versioned, replicated to Frankfurt and tiered down automatically.',
    debriefHeading: 'Key takeaways',
    columns: { before: 'Start', after: 'Now' },
    metricsTitle: 'S3 posture',
    comparison: [
      { topic: 'media-public-assets', before: 'No hosting, no policy: 403 for everyone.', after: 'Website hosting plus Allow * s3:GetObject only.' },
      { topic: 'compliance-audit-logs', before: 'Public access possible, no versioning.', after: 'Block Public Access and versioning on.' },
      { topic: 'Disaster recovery', before: 'Single copy in eu-west-1.', after: 'Cross-Region Replication to eu-central-1.' },
      { topic: 'Storage cost', before: 'Everything in S3 Standard forever.', after: 'Standard-IA at 30 days, Deep Archive at 90 days.' },
    ],
    examTraps: [
      { heading: 'Versioning first, then replication', body: 'You cannot enable replication on a bucket without versioning, and the destination needs it as well. A question where replication "fails to save" usually has versioning off on one side.' },
      { heading: 'Public read is not public write', body: 'Static website scenarios want s3:GetObject for Principal "*". Any answer that grants s3:* or PutObject publicly is wrong, and Block Public Access must be off on that bucket for the policy to apply.' },
      { heading: 'Lifecycle minimums', body: 'Standard to Standard-IA or One Zone-IA needs at least 30 days. IA classes have a 30-day minimum storage charge, Glacier Flexible 90 days and Deep Archive 180 days, so do not transition short-lived objects.' },
    ],
    metrics: ({ before, after, region }) => {
      const b = summarizeS3(before.nodes, region);
      const a = summarizeS3(after.nodes, region);
      return {
        rows: [
          ['Media bucket access', b.mediaAccess, a.mediaAccess],
          ['Audit logs exposure', b.logsBlock, a.logsBlock],
          ['Versioning (source / replica)', b.versioning, a.versioning],
          ['Replication', b.replication, a.replication],
          ['Lifecycle', b.lifecycle, a.lifecycle],
        ],
        notes: [],
      };
    },
    costNarrative: (b, a) =>
      `The estimate changes by ${a >= b ? '+' : '−'}${formatUsd(Math.abs(a - b))}/mo, mostly inter-region replication transfer. Lifecycle savings on aged logs are not included in this simple estimate.`,
  },
};


const challenge14: ChallengeEntry = {
  track: 'daily',
  ...CHALLENGE_14_METADATA,
  symptoms: [...CHALLENGE_14_SYMPTOMS],
  goals: [...CHALLENGE_14_GOALS],
  hints: [...CHALLENGE_14_HINTS],
  createScenario: createChallenge14Scenario,
  evaluate: ({ nodes, edges }) => evaluateChallenge14(nodes, edges),
  debrief: [
    { heading: 'Root is for break-glass only', body: 'The root user cannot be restricted by IAM policies. Enable MFA, delete root access keys, lock the credentials away and do daily work as IAM users or federated identities. A few tasks (closing the account, changing the support plan) still require root.' },
    { heading: 'Groups scale, user policies drift', body: 'Attach policies to IAM groups and put users in them. Moving someone between teams is one change, and an audit reads the group instead of every user. Prefer least privilege: grant only the actions and resources the job needs.' },
    { heading: 'Roles replace access keys on AWS compute', body: 'An EC2 instance profile gives the instance temporary credentials from STS that rotate automatically and never touch the disk. Scope the role to exactly s3:PutObject on arn:aws:s3:::prod-db-backups/* and trust only ec2.amazonaws.com.' },
  ],
  solvedReview: {
    title: 'Challenge Solved — Least Privilege, No Hardcoded Keys',
    subtitle: 'Root is locked down, permissions flow through groups and the backup worker uses temporary role credentials.',
    debriefHeading: 'SAA-C03 IAM debrief',
    columns: { before: 'Start', after: 'Now' },
    metricsTitle: 'Design posture',
    comparison: [
      { topic: 'Root account', before: 'No MFA, used daily.', after: 'MFA on, break-glass only.' },
      { topic: 'Human access', before: 'Policies attached to four users.', after: 'Developers and Operations groups with scoped policies.' },
      { topic: 'Backup worker', before: 'Static AKIA key on disk.', after: 'EC2 instance-profile role, s3:PutObject on one bucket path.' },
    ],
    examTraps: [
      { heading: 'Roles over keys', body: 'Any answer that stores access keys on an EC2 instance is wrong. Use an IAM role for EC2; keys are for humans or systems outside AWS.' },
      { heading: 'Groups hold permissions', body: 'Groups cannot be nested and cannot be a Principal in a resource policy, but they are the right way to manage permissions for many users.' },
      { heading: 'MFA on root first', body: 'The first hardening step for a new account is MFA on the root user, not creating more admins.' },
    ],
    metrics: ({ before, after }) => {
      const b = summarizeIam(before.nodes, before.edges);
      const a = summarizeIam(after.nodes, after.edges);
      return {
        rows: [
          ['Root account', b.root, a.root],
          ['Human access', b.users, a.users],
          ['Backup credential', b.backup, a.backup],
        ],
        notes: [],
      };
    },
    costNarrative: (b, a) =>
      `IAM changes are free: the estimate does not change (${a >= b ? '+' : '−'}${formatUsd(Math.abs(a - b))}/mo).`,
  },
};

const challenge15: ChallengeEntry = {
  track: 'daily',
  ...CHALLENGE_15_METADATA,
  symptoms: [...CHALLENGE_15_SYMPTOMS],
  goals: [...CHALLENGE_15_GOALS],
  hints: [...CHALLENGE_15_HINTS],
  createScenario: createChallenge15Scenario,
  evaluate: ({ nodes, edges }) => evaluateChallenge15(nodes, edges),
  debrief: [
    { heading: 'A subnet is public because of its route table', body: 'A public subnet has a route 0.0.0.0/0 to an Internet Gateway; a private subnet does not. Instances in public subnets also need a public or Elastic IP to be reachable.' },
    { heading: 'NAT Gateway: outbound only, and in a public subnet', body: 'A NAT Gateway lets private instances start connections to the internet (patches, APIs) while blocking unsolicited inbound traffic. It needs a public IP and must sit in a public subnet because its own traffic leaves through the Internet Gateway. Put one NAT per AZ for resilience.' },
    { heading: 'AWS reserves 5 addresses per subnet', body: 'The first four and the last address of every subnet are reserved (network, VPC router, DNS, future use, broadcast), so a /24 gives 251 usable IPs, not 256.' },
  ],
  solvedReview: {
    title: 'Challenge Solved — Isolated Backend with Safe Outbound Access',
    subtitle: 'Web servers are public, the backend is private, and a NAT Gateway in a public subnet gives it outbound-only internet.',
    debriefHeading: 'SAA-C03 VPC debrief',
    columns: { before: 'Start', after: 'Now' },
    metricsTitle: 'Design posture',
    comparison: [
      { topic: 'Subnets', before: 'One public subnet in one AZ.', after: 'Public and private subnets in two AZs.' },
      { topic: 'Backend servers', before: 'Public IPs, route to the IGW.', after: 'Private, outbound via NAT only.' },
      { topic: 'Patching', before: 'Direct from the internet.', after: 'Through a NAT Gateway in a public subnet.' },
    ],
    examTraps: [
      { heading: 'NAT in a private subnet', body: 'A NAT Gateway in a private subnet cannot reach the Internet Gateway, so the private route table points at a dead end and traffic is dropped.' },
      { heading: 'Bastion vs NAT', body: 'A NAT Gateway is for outbound traffic from private instances. Inbound admin access needs a bastion or Session Manager, not NAT.' },
      { heading: 'Per-AZ NAT', body: 'A single NAT is a single AZ point of failure; exam answers for high availability use one NAT Gateway per AZ with per-AZ route tables.' },
    ],
    metrics: ({ before, after }) => {
      const b = summarizeVpc(before.nodes);
      const a = summarizeVpc(after.nodes);
      return {
        rows: [
          ['Subnets', b.subnets, a.subnets],
          ['Web tier', b.web, a.web],
          ['Backend tier', b.backend, a.backend],
          ['Egress', b.nat, a.nat],
        ],
        notes: [],
      };
    },
    costNarrative: (b, a) =>
      `A NAT Gateway adds about ${a >= b ? '+' : '−'}${formatUsd(Math.abs(a - b))}/mo (hourly charge plus data processing). It buys private, patchable backend servers.`,
  },
};

const challenge16: ChallengeEntry = {
  track: 'daily',
  ...CHALLENGE_16_METADATA,
  symptoms: [...CHALLENGE_16_SYMPTOMS],
  goals: [...CHALLENGE_16_GOALS],
  hints: [...CHALLENGE_16_HINTS],
  createScenario: createChallenge16Scenario,
  evaluate: ({ nodes, edges }) => evaluateChallenge16(nodes, edges),
  debrief: [
    { heading: 'ALB for Layer 7 routing', body: 'Application Load Balancers route by host, path or header. Listener rules send /api/* to one target group and everything else to another. NLB (Layer 4) has no path rules and GWLB inserts security appliances.' },
    { heading: 'TLS termination with ACM', body: 'Attach an ACM certificate to an HTTPS listener on 443 and the ALB decrypts traffic, offloading TLS from instances. Public ACM certificates are free and renew automatically once validated.' },
    { heading: 'Scale on metrics and on the calendar', body: 'Target tracking keeps a metric (average CPU 60%) near a target. Scheduled actions change capacity at known times such as a Friday peak. Spread the group across two AZs and use ELB health checks so unhealthy instances are replaced.' },
  ],
  solvedReview: {
    title: 'Challenge Solved — Secure, Routed and Elastic',
    subtitle: 'HTTPS terminates at the ALB, paths are routed to the right target groups and the fleet scales itself.',
    debriefHeading: 'SAA-C03 ELB and Auto Scaling debrief',
    columns: { before: 'Start', after: 'Now' },
    metricsTitle: 'Design posture',
    comparison: [
      { topic: 'Entry point', before: 'Raw HTTP to one instance.', after: 'ALB with HTTPS and an ACM certificate.' },
      { topic: 'Routing', before: 'Everything hits one box.', after: '/api/* → api-tg, default → web-tg.' },
      { topic: 'Capacity', before: 'One instance.', after: 'ASG 2–6 across two AZs, CPU target tracking plus Friday schedule.' },
    ],
    examTraps: [
      { heading: 'ALB vs NLB', body: 'Path-based routing is an ALB feature. NLB is for TCP/UDP/TLS at extreme performance or static IPs.' },
      { heading: 'Target tracking vs scheduled', body: 'Use target tracking for reactive scaling and scheduled scaling when the peak is predictable; they can be combined.' },
      { heading: 'ELB health checks', body: 'With only EC2 status checks an ASG will not replace an instance whose application has failed; choose the ELB health check type.' },
    ],
    metrics: ({ before, after }) => {
      const b = summarizeElasticity(before.nodes, before.edges);
      const a = summarizeElasticity(after.nodes, after.edges);
      return {
        rows: [
          ['Entry point', b.entry, a.entry],
          ['Compute', b.compute, a.compute],
          ['Scaling', b.scaling, a.scaling],
        ],
        notes: [],
      };
    },
    costNarrative: (b, a) =>
      `The elastic design changes the estimate by ${a >= b ? '+' : '−'}${formatUsd(Math.abs(a - b))}/mo (ALB, extra instances).`,
  },
};

const challenge17: ChallengeEntry = {
  track: 'daily',
  ...CHALLENGE_17_METADATA,
  symptoms: [...CHALLENGE_17_SYMPTOMS],
  goals: [...CHALLENGE_17_GOALS],
  hints: [...CHALLENGE_17_HINTS],
  createScenario: createChallenge17Scenario,
  evaluate: ({ nodes, edges }) => evaluateChallenge17(nodes, edges),
  debrief: [
    { heading: 'Layered defenses', body: 'WAF blocks Layer 7 attacks such as SQL injection at the ALB, Shield covers DDoS, Cognito authenticates users, Secrets Manager removes hardcoded credentials and rotates them, KMS encrypts data at rest and Macie, GuardDuty, Inspector and Detective find and investigate problems.' },
    { heading: 'Customer managed keys', body: 'A customer managed KMS key gives you the key policy, automatic rotation, audit in CloudTrail and the ability to disable it. Use the same CMK for S3 (SSE-KMS), EBS and RDS where one control point is useful.' },
    { heading: 'Know the detection services', body: 'GuardDuty analyses logs (CloudTrail, VPC Flow, DNS) for threats; Inspector scans workloads for vulnerabilities; Macie finds PII in S3; Detective builds graphs for root-cause investigation.' },
  ],
  solvedReview: {
    title: 'Challenge Solved — Defense in Depth',
    subtitle: 'Every layer from the edge to the data now has a control and a detective.',
    debriefHeading: 'SAA-C03 security services debrief',
    columns: { before: 'Start', after: 'Now' },
    metricsTitle: 'Design posture',
    comparison: [
      { topic: 'Edge', before: 'ALB open to everything.', after: 'WAF (SQLi + custom rule) and Shield on the ALB.' },
      { topic: 'Secrets', before: 'DB password in app config.', after: 'Secrets Manager with automatic rotation.' },
      { topic: 'Data', before: 'Unencrypted S3, EBS and RDS.', after: 'One customer managed KMS key, Macie on the PII bucket.' },
      { topic: 'Detection', before: 'None.', after: 'GuardDuty, Inspector and Detective on.' },
    ],
    examTraps: [
      { heading: 'Which service finds what', body: 'PII in S3 is Macie, threats from logs is GuardDuty, software vulnerabilities is Inspector, investigation is Detective.' },
      { heading: 'SQL injection', body: 'SQL injection and XSS are blocked by WAF, not by security groups or NACLs.' },
      { heading: 'Rotation', body: 'Automatic rotation of database credentials points to Secrets Manager.' },
    ],
    metrics: ({ before, after }) => {
      const b = summarizeSecurity(before.nodes, before.edges);
      const a = summarizeSecurity(after.nodes, after.edges);
      return {
        rows: [
          ['WAF on the ALB', b.waf, a.waf],
          ['DB credentials', b.secrets, a.secrets],
          ['Encryption', b.encryption, a.encryption],
          ['Detection', b.detection, a.detection],
        ],
        notes: [],
      };
    },
    costNarrative: (b, a) =>
      `The security services add ${a >= b ? '+' : '−'}${formatUsd(Math.abs(a - b))}/mo (WAF, KMS, Secrets Manager, GuardDuty, Inspector, Macie, Detective at this scale).`,
  },
};

const challenge18: ChallengeEntry = {
  track: 'daily',
  ...CHALLENGE_18_METADATA,
  symptoms: [...CHALLENGE_18_SYMPTOMS],
  goals: [...CHALLENGE_18_GOALS],
  hints: [...CHALLENGE_18_HINTS],
  createScenario: createChallenge18Scenario,
  evaluate: ({ nodes, edges }) => evaluateChallenge18(nodes, edges),
  debrief: [
    { heading: 'Use the managed AI service that matches the data', body: 'Rekognition analyses images and video (including content moderation), Textract extracts text, forms and tables from scanned documents, Transcribe converts speech to text (with PII redaction) and Comprehend analyses text (sentiment, entities, PII).' },
    { heading: 'Textract vs Comprehend', body: 'Comprehend cannot read a scanned PDF because it needs digital text. Textract is the OCR step that produces text and structure from images of documents.' },
    { heading: 'Do not build what you can call', body: 'SageMaker is for custom models you train yourself. When a pre-trained API meets the requirement it is faster, cheaper and needs no ML team.' },
  ],
  solvedReview: {
    title: 'Challenge Solved — Managed AI Pipeline',
    subtitle: 'Images are moderated, invoices become structured data and angry callers are escalated, all with managed APIs.',
    debriefHeading: 'SAA-C03 AI services debrief',
    columns: { before: 'Start', after: 'Now' },
    metricsTitle: 'Design posture',
    comparison: [
      { topic: 'Avatars', before: 'Published unchecked.', after: 'Rekognition content moderation.' },
      { topic: 'Invoices', before: 'Retyped by hand.', after: 'Textract forms and tables.' },
      { topic: 'Calls', before: 'Unheard audio with PII.', after: 'Transcribe (redacted) → Comprehend sentiment → escalation queue.' },
    ],
    examTraps: [
      { heading: 'Textract, not Comprehend, for PDFs', body: 'Extracting fields or tables from scanned documents is Textract.' },
      { heading: 'Redact before analysing', body: 'Turn on Transcribe PII redaction so downstream services and humans never see raw PII.' },
      { heading: 'No SageMaker by default', body: 'Pick SageMaker only when no managed AI service covers the use case.' },
    ],
    metrics: ({ before, after }) => {
      const b = summarizeAi(before.nodes, before.edges);
      const a = summarizeAi(after.nodes, after.edges);
      return {
        rows: [
          ['Avatars', b.avatars, a.avatars],
          ['Invoices', b.invoices, a.invoices],
          ['Calls', b.calls, a.calls],
          ['Custom models', b.models, a.models],
        ],
        notes: [],
      };
    },
    costNarrative: (b, a) =>
      `The managed AI services change the estimate by ${a >= b ? '+' : '−'}${formatUsd(Math.abs(a - b))}/mo at this volume, with no model training or hosting cost.`,
  },
};

export const CHALLENGES: ChallengeEntry[] = [challenge01, challenge02, challenge03, challenge04, challenge05, challenge06, challenge07, challenge08, challenge09, challenge10, challenge11, challenge12, challenge13, challenge14, challenge15, challenge16, challenge17, challenge18].map(
  (entry) => ({ ...entry, briefing: CHALLENGE_BRIEFINGS[entry.id] })
);

export const getChallenge = (id: string | null | undefined): ChallengeEntry | undefined =>
  CHALLENGES.find((challenge) => challenge.id === id);

export { CHALLENGE_01_ID };
