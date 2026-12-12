import type { AppNode } from '../store/useArchStore';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import { CHALLENGE_09_REGION } from '../data/challenge09';
import { AWS_REGIONS } from '../data/awsCatalog';
import { ancestors, cfg, indexNodes, strList, subnetAzs } from './vpcGraph';

/** Deterministic, pure evaluator for Daily Challenge 1 (region, multi-AZ, shared responsibility). */

export interface Challenge09Context {
  nodes: AppNode[];
  region: string;
}

const COMPUTE = new Set(['ec2', 'asg']);

const RESPONSIBILITY: Array<{ key: string; question: string; answer: 'Customer' | 'AWS'; why: string }> = [
  { key: 'osPatchingOwner', question: 'Guest OS patching', answer: 'Customer', why: 'On EC2 (IaaS) you patch the operating system and everything above it.' },
  { key: 'guestFirewallOwner', question: 'Security groups / guest firewall', answer: 'Customer', why: 'Network access rules for your instances are configured by you.' },
  { key: 'hypervisorOwner', question: 'Hypervisor and host hardware', answer: 'AWS', why: 'AWS runs and secures the virtualisation layer and physical hosts.' },
  { key: 'physicalSecurityOwner', question: 'Physical data-centre security', answer: 'AWS', why: 'Facilities, power, cooling and physical access are always AWS responsibility.' },
];

function result(id: string, label: string, findings: Array<[boolean, string]>): ChallengeCheck {
  return { id, label, passed: findings.every(([ok]) => ok), detail: findings.map(([ok, t]) => `${ok ? '✅' : '❌'} ${t}`).join(' ') };
}

const computeNodes = (nodes: AppNode[]) => nodes.filter((n) => COMPUTE.has(n.data.serviceType));

/** Availability Zones a compute node runs in: its parent subnet plus any extra subnets it spans. */
function computeAzs(node: AppNode, nodes: AppNode[]): string[] {
  const byId = indexNodes(nodes);
  const ids = new Set(strList(cfg(node).subnetIds));
  for (const parent of ancestors(node, byId)) if (parent.data.serviceType === 'subnet') ids.add(parent.id);
  return [...new Set([...ids].flatMap((id) => subnetAzs(byId.get(id))))].sort();
}

export function checkDataResidencyRegion({ nodes, region }: Challenge09Context): ChallengeCheck {
  const label = 'The Region is Europe (Frankfurt) eu-central-1 so customer data stays in Germany.';
  const name = AWS_REGIONS[region]?.name ?? region;
  const isEu = region.startsWith('eu-');
  const strays = nodes
    .filter((n) => n.data.serviceType === 'subnet')
    .filter((n) => subnetAzs(n).some((az) => !az.startsWith(CHALLENGE_09_REGION)));
  return result('data-residency-region', label, [
    [
      region === CHALLENGE_09_REGION,
      region === CHALLENGE_09_REGION
        ? 'Region is eu-central-1 (Frankfurt).'
        : isEu
          ? `Region is ${name}. It is in the EU but the requirement is Frankfurt: data must stay in Germany, so choose eu-central-1.`
          : `Region is ${name}. Regulated EU customer data must not leave the EU: moving it to a non-EU Region breaks data-residency rules (GDPR). Choose Europe (Frankfurt) eu-central-1.`,
    ],
    [strays.length === 0, strays.length ? `Subnets still in another Region: ${strays.map((n) => n.id).join(', ')}.` : 'All subnets are in Frankfurt Availability Zones.'],
  ]);
}

export function checkMultiAzCompute({ nodes, region }: Challenge09Context): ChallengeCheck {
  const label = 'Compute runs in at least two distinct Availability Zones of the Region.';
  const compute = computeNodes(nodes);
  const azs = [...new Set(compute.flatMap((n) => computeAzs(n, nodes)))].filter((az) => az.startsWith(region));
  const unplaced = compute.filter((n) => computeAzs(n, nodes).length === 0);
  return result('multi-az-compute', label, [
    [compute.length > 0, compute.length ? `Found ${compute.length} compute resource(s).` : 'Add EC2 instances to the subnets.'],
    [unplaced.length === 0 && compute.length > 0, unplaced.length ? `Not inside a subnet (so no AZ): ${unplaced.map((n) => n.id).join(', ')}.` : 'Every compute resource sits in a subnet.'],
    [
      azs.length >= 2,
      azs.length >= 2
        ? `Compute spans ${azs.join(' and ')}.`
        : `Compute only runs in ${azs.length === 1 ? azs[0] : 'one AZ'}. If that data centre fails, the whole application is down: the blast radius is 100%. Put an instance in a second Availability Zone (set app-subnet-b to eu-central-1b and place a server in it).`,
    ],
  ]);
}

export function checkSharedResponsibility({ nodes }: Challenge09Context): ChallengeCheck {
  const label = 'Shared Responsibility Model: customer owns OS patching and security groups, AWS owns the hypervisor and physical security.';
  const compute = computeNodes(nodes);
  const findings: Array<[boolean, string]> = [[compute.length > 0, compute.length ? 'There are instances to classify.' : 'Add EC2 instances first.']];
  for (const node of compute) {
    for (const item of RESPONSIBILITY) {
      const value = String(cfg(node)[item.key] ?? 'Not set');
      const ok = value === item.answer;
      findings.push([
        ok,
        ok
          ? `${node.id}: ${item.question} → ${item.answer}.`
          : value === 'Not set'
            ? `${node.id}: set who owns "${item.question}".`
            : `${node.id}: "${item.question}" is not ${value === 'AWS' ? "AWS's" : "the customer's"} job. ${item.why}`,
      ]);
    }
  }
  return result('shared-responsibility', label, findings);
}

export function evaluateChallenge09(nodes: AppNode[], region: string): ChallengeEvaluation {
  const ctx = { nodes, region };
  const checks = [checkDataResidencyRegion(ctx), checkMultiAzCompute(ctx), checkSharedResponsibility(ctx)];
  const n = checks.filter((c) => c.passed).length;
  return { passed: n === checks.length, score: Math.round((n / checks.length) * 100), checks };
}

export function summarizeResidency(nodes: AppNode[], region: string) {
  const compute = computeNodes(nodes);
  const azs = [...new Set(compute.flatMap((n) => computeAzs(n, nodes)))];
  const correct = compute.reduce((sum, n) => sum + RESPONSIBILITY.filter((r) => String(cfg(n)[r.key]) === r.answer).length, 0);
  return {
    regionName: AWS_REGIONS[region]?.name ?? region,
    compliant: region === CHALLENGE_09_REGION,
    azCount: azs.length,
    instances: compute.length,
    correct,
    total: compute.length * RESPONSIBILITY.length,
  };
}
