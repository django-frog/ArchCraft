import type { AppNode } from '../store/useArchStore';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import type { AwsPricesFile } from '../types/architecture';
import { CHALLENGE_10_BUDGET_USD } from '../data/challenge10';
import { EC2_FAMILIES, PURCHASING_MODELS, type PurchasingKind } from '../data/ec2Pricing';
import { summarizeCost } from './challengeCost';
import { cfg } from './vpcGraph';

/** Deterministic evaluator for Daily Challenge 2 (EC2 families and purchasing models). */

const WEB = 'web-portal';
const BATCH = 'video-transcoder';
const CACHE = 'session-cache';

const family = (n: AppNode | undefined) => String(cfg(n)?.instanceFamily ?? 'Not set');
const kind = (n: AppNode | undefined): PurchasingKind => PURCHASING_MODELS[String(cfg(n)?.purchasingModel ?? 'Not set')]?.kind ?? 'unset';
const model = (n: AppNode | undefined) => String(cfg(n)?.purchasingModel ?? 'Not set');
const find = (nodes: AppNode[], id: string) => nodes.find((n) => n.id === id);

function result(id: string, label: string, findings: Array<[boolean, string]>): ChallengeCheck {
  return { id, label, passed: findings.every(([ok]) => ok), detail: findings.map(([ok, t]) => `${ok ? '✅' : '❌'} ${t}`).join(' ') };
}

function familyFinding(n: AppNode | undefined, name: string, allowed: string[], kindName: string, why: string): [boolean, string] {
  if (!n) return [false, `${name} workload is missing from the canvas.`];
  const f = family(n);
  if (allowed.includes(f)) return [true, `${name} uses ${f} (${EC2_FAMILIES[f].label}).`];
  if (f === 'Not set') return [false, `${name}: choose an instance family. ${why}`];
  return [false, `${name} uses ${f} (${EC2_FAMILIES[f]?.label ?? f}), not ${kindName}. ${why}`];
}

export function checkWebPortal(nodes: AppNode[]): ChallengeCheck {
  const n = find(nodes, WEB);
  const k = kind(n);
  const commit = k === 'reserved' || k === 'savings-plan';
  return result('web-portal', 'Web Portal: General Purpose family (M5/T3) with a Reserved Instance or Compute Savings Plan.', [
    familyFinding(n, 'Web Portal', ['M5', 'T3'], 'General Purpose', 'A balanced web tier fits M5 or T3.'),
    [
      commit,
      commit ? `Web Portal is covered by ${model(n)}.`
        : k === 'on-demand' || k === 'unset'
          ? 'Web Portal pays On-Demand for a load that is steady 24/7 for 3 years. Commit with a Reserved Instance or Compute Savings Plan to save roughly 30–60%.'
          : 'Web Portal is on Spot. It must stay up 24/7, and Spot capacity can be reclaimed with 2 minutes notice. Use a Reserved Instance or Compute Savings Plan.',
    ],
  ]);
}

export function checkTranscoder(nodes: AppNode[]): ChallengeCheck {
  const n = find(nodes, BATCH);
  const k = kind(n);
  return result('video-transcoder', 'Video Transcoder: Compute Optimized family (C5/C6g) on Spot Instances.', [
    familyFinding(n, 'Video Transcoder', ['C5', 'C6g'], 'Compute Optimized', 'Transcoding is CPU bound, so pick a C family.'),
    [
      k === 'spot',
      k === 'spot' ? 'Video Transcoder runs on Spot: stateless and checkpointed batch work tolerates interruption and saves up to 90%.'
        : k === 'reserved' || k === 'savings-plan'
          ? 'A commitment is wasted on a job that only runs at night. Stateless, resumable batch work should use Spot for up to 90% savings.'
          : 'Video Transcoder pays On-Demand. Because the job can resume from a checkpoint after an interruption, Spot gives up to 90% savings.',
    ],
  ]);
}

export function checkSessionStore(nodes: AppNode[]): ChallengeCheck {
  const n = find(nodes, CACHE);
  const k = kind(n);
  return result('session-cache', 'Session Store: Memory Optimized family (R5/R6i), not on Spot.', [
    familyFinding(n, 'Session Store', ['R5', 'R6i'], 'Memory Optimized', 'An in-memory store needs lots of RAM per vCPU, which is what R families provide.'),
    [
      k !== 'spot',
      k === 'spot' ? 'Session Store is on Spot: a reclaimed instance wipes in-memory sessions and logs users out. Keep stateful tiers off Spot.' : 'Session Store is not on Spot, so sessions survive.',
    ],
  ]);
}

export interface SlaRisk { workload: string; reason: string }

/** Workloads whose purchasing model puts availability at risk. */
export function slaRisks(nodes: AppNode[]): SlaRisk[] {
  const risks: SlaRisk[] = [];
  if (kind(find(nodes, WEB)) === 'spot') risks.push({ workload: 'Web Portal', reason: 'Spot can be reclaimed' });
  if (kind(find(nodes, CACHE)) === 'spot') risks.push({ workload: 'Session Store', reason: 'Spot loses in-memory sessions' });
  return risks;
}

export const isFullyConfigured = (nodes: AppNode[]) =>
  [WEB, BATCH, CACHE].every((id) => family(find(nodes, id)) !== 'Not set' && kind(find(nodes, id)) !== 'unset');

export function checkBudgetAndSla({ nodes, region, prices }: { nodes: AppNode[]; region: string; prices: AwsPricesFile | null }): ChallengeCheck {
  const total = summarizeCost(nodes, region, prices).total;
  const risks = slaRisks(nodes);
  const configured = isFullyConfigured(nodes);
  return result('budget-and-sla', `Monthly cost stays at or under $${CHALLENGE_10_BUDGET_USD} while the SLA holds.`, [
    [configured, configured ? 'All three workloads have a family and a purchasing model.' : 'Configure the family and purchasing model of all three workloads first.'],
    [total <= CHALLENGE_10_BUDGET_USD, `Estimated cost is $${Math.round(total)}/mo against a $${CHALLENGE_10_BUDGET_USD} budget.`],
    [risks.length === 0, risks.length ? `SLA at risk: ${risks.map((r) => `${r.workload} (${r.reason})`).join('; ')}.` : 'No always-on or stateful workload depends on interruptible capacity.'],
  ]);
}

export function evaluateChallenge10(nodes: AppNode[], region: string, prices: AwsPricesFile | null): ChallengeEvaluation {
  const checks = [checkWebPortal(nodes), checkTranscoder(nodes), checkSessionStore(nodes), checkBudgetAndSla({ nodes, region, prices })];
  const n = checks.filter((c) => c.passed).length;
  return { passed: n === checks.length, score: Math.round((n / checks.length) * 100), checks };
}

export function meterChallenge10(nodes: AppNode[], region: string, prices: AwsPricesFile | null) {
  const total = summarizeCost(nodes, region, prices).total;
  const risks = slaRisks(nodes);
  return [
    {
      label: 'Monthly cost',
      value: `$${Math.round(total)}`,
      detail: `Budget $${CHALLENGE_10_BUDGET_USD}${total > CHALLENGE_10_BUDGET_USD ? ` · over by $${Math.round(total - CHALLENGE_10_BUDGET_USD)}` : ' · within budget'}`,
      tone: total <= CHALLENGE_10_BUDGET_USD ? ('ok' as const) : total <= CHALLENGE_10_BUDGET_USD * 1.25 ? ('warn' as const) : ('bad' as const),
    },
    {
      label: 'SLA',
      value: risks.length ? 'At risk' : 'Protected',
      detail: risks.length ? risks.map((r) => `${r.workload}: ${r.reason}`).join('; ') : 'No always-on or stateful tier on Spot',
      tone: risks.length ? ('bad' as const) : ('ok' as const),
    },
  ];
}

export function summarizeRightSizing(nodes: AppNode[], region: string, prices: AwsPricesFile | null) {
  const f = (id: string) => family(find(nodes, id));
  const m = (id: string) => model(find(nodes, id)).replace(/ \(.*\)$/, '');
  return {
    total: summarizeCost(nodes, region, prices).total,
    web: `${f(WEB)} · ${m(WEB)}`,
    batch: `${f(BATCH)} · ${m(BATCH)}`,
    cache: `${f(CACHE)} · ${m(CACHE)}`,
    sla: slaRisks(nodes).length ? 'At risk' : 'Protected',
  };
}
