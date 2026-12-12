import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_10_ID = 'daily-02-right-sizing-ec2-families-purchasing-models';
export const CHALLENGE_10_BUDGET_USD = 700;

export const CHALLENGE_10_METADATA = {
  id: CHALLENGE_10_ID,
  title: 'Day 2: Right-Sizing EC2 Families & Purchasing Models',
  domain: 'Design Cost-Optimized Architectures',
  difficulty: 'Beginner',
  estimatedTime: '10–15 mins',
  sourcePattern:
    'A streaming platform runs three workloads on EC2: a steady 24/7 web portal with predictable traffic for the next 3 years, a fault-tolerant nightly video transcoding batch job that can resume when interrupted, and a high-throughput in-memory session store with a high RAM-to-vCPU ratio. Every workload is unconfigured and billed On-Demand. Choose the right instance family and purchasing model for each, and keep the monthly bill under budget without breaking the SLA.',
} as const;

export const CHALLENGE_10_SYMPTOMS = [
  { title: 'Everything is On-Demand', text: 'All three workloads pay full On-Demand price, even the portal whose load is predictable for 3 years. The monthly bill is far over the budget.' },
  { title: 'No Instance Family Chosen', text: 'The instance family is unset, so nothing matches the workload shape: CPU-bound transcoding, memory-bound session store and a balanced web tier all run on a generic type.' },
  { title: 'Interruptible Work Not Exploited', text: 'The nightly transcoder is stateless and resumable, the perfect candidate for deeply discounted Spot capacity, yet it pays the On-Demand rate.' },
] as const;

export const CHALLENGE_10_GOALS = [
  'Web portal: pick a General Purpose family (M5 or T3) and a 1 or 3 year Reserved Instance or Compute Savings Plan.',
  'Video transcoder: pick a Compute Optimized family (C5 or C6g) and Spot Instances.',
  'Session store: pick a Memory Optimized family (R5 or R6i) and keep it off Spot so sessions are not lost.',
  `Keep the total monthly estimate at or under $${CHALLENGE_10_BUDGET_USD} while the SLA meter stays green.`,
] as const;

export const CHALLENGE_10_HINTS = [
  { tier: 'Tier 1 · Match family to workload', text: 'Families are built around a resource ratio: M and T balance CPU and memory, C has more CPU per GB, R has more memory per vCPU. Select each workload and set Instance Family in the Inspector.' },
  { tier: 'Tier 2 · Match purchasing model to load shape', text: 'Predictable 24/7 load for years is what Reserved Instances and Savings Plans discount. Interruptible, resumable, stateless work belongs on Spot (up to 90% off). Anything that must stay up or holds state should not be on Spot.' },
  { tier: 'Tier 3 · Check the meters', text: 'Watch the cost and SLA meters in the challenge header. Portal: M5 + 3-Yr Reserved or Savings Plan. Transcoder: C5 or C6g + Spot. Session store: R5 or R6i + On-Demand (or a commitment). That lands well under budget.' },
] as const;

export function createChallenge10Scenario(): ChallengeScenarioGraph {
  const workload = (id: string, label: string, y: number, count: number, notes: string): AppNode => ({
    id, type: 'serviceNode', position: { x: 80, y },
    data: {
      label, serviceType: 'ec2', securityGroupIds: [],
      config: {
        ...AWS_CATALOG.ec2.defaultConfig,
        instanceType: 'm6i.xlarge', count, rootVolumeGb: 30,
        instanceFamily: 'Not set', instanceSize: 'xlarge', purchasingModel: 'Not set',
      },
      notes,
    },
  });
  const nodes: AppNode[] = [
    workload('web-portal', 'Web Portal', 60, 2, 'Steady 24/7 traffic, predictable for 3 years. Must stay available.'),
    workload('video-transcoder', 'Video Transcoder', 260, 4, 'Nightly batch, CPU heavy, stateless and resumable from checkpoints.'),
    workload('session-cache', 'In-Memory Session Store', 460, 2, 'High-throughput in-memory sessions. High RAM per vCPU. Losing a node drops sessions.'),
  ];
  return { projectName: 'StreamLine — EC2 Cost Right-Sizing', region: 'us-east-1', nodes, edges: [] as AppEdge[], securityGroups: [] };
}
