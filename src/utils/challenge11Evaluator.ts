import type { AppNode } from '../store/useArchStore';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import type { NaclRule, SecurityGroup } from '../types/architecture';
import { CHALLENGE_11_ADMIN_CIDR, CHALLENGE_11_ADMIN_IP, CHALLENGE_11_USER_IP } from '../data/challenge11';
import { describeNaclRule, evaluateNacl, isOpenToWorld, portIn, sgAllowsInbound, type Proto } from './packetTrace';
import { cfg, defaultRoute, indexNodes, nearestSubnet, vpcOf } from './vpcGraph';

/** Deterministic evaluator and packet-trace simulator for Daily Challenge 3 (Security Groups vs NACLs). */

const SERVER_ID = 'web-server';
const EPHEMERAL_PROBES = [1024, 32768, 49152, 65535];

export interface TraceStep { hop: string; ok: boolean; detail: string }
export interface Trace { name: string; client: string; port: number; steps: TraceStep[]; delivered: boolean; droppedAt?: string }

const naclRulesFor = (nodes: AppNode[], subnetId: string): NaclRule[] | null => {
  const nacls = nodes.filter((n) => n.data.serviceType === 'nacl' && String(cfg(n).attachedSubnetId || n.parentId || '') === subnetId);
  if (!nacls.length) return null; // the default NACL allows everything
  return nacls.flatMap((n) => (Array.isArray(cfg(n).rules) ? (cfg(n).rules as NaclRule[]) : []));
};

/** Follow one client flow: route, inbound NACL, Security Group, then the reply through the outbound NACL. */
export function traceFlow(nodes: AppNode[], groups: SecurityGroup[], name: string, client: string, port: number): Trace {
  const steps: TraceStep[] = [];
  const done = (droppedAt?: string): Trace => ({ name, client, port, steps, delivered: !droppedAt, droppedAt });
  const fail = (hop: string, detail: string) => { steps.push({ hop, ok: false, detail }); return done(hop); };
  const pass = (hop: string, detail: string) => steps.push({ hop, ok: true, detail });
  const proto: Proto = 'TCP';

  const byId = indexNodes(nodes);
  const server = byId.get(SERVER_ID);
  const subnet = server ? nearestSubnet(server, byId) : undefined;
  if (!server || !subnet) return fail('Instance', 'The web server must sit inside the public subnet.');
  const vpc = vpcOf(subnet, byId);

  const hasIgw = nodes.some((n) => n.data.serviceType === 'igw' && vpc && vpcOf(n, byId)?.id === vpc.id);
  const route = defaultRoute(subnet, nodes);
  if (!hasIgw || route?.kind !== 'igw') return fail('Internet Gateway', 'The subnet has no 0.0.0.0/0 route to an attached Internet Gateway.');
  pass('Internet Gateway', 'Route 0.0.0.0/0 → igw delivers the packet to the subnet.');
  if (!cfg(server).publicIp && !cfg(subnet).mapPublicIpOnLaunch) return fail('Public IP', 'The instance has no public IP address.');

  const nacl = naclRulesFor(nodes, subnet.id);
  if (nacl) {
    const inbound = evaluateNacl(nacl, 'inbound', proto, port, client);
    if (!inbound.allowed) {
      return fail('NACL inbound', inbound.rule
        ? `Dropped by ${describeNaclRule(inbound.rule, inbound.number)}. Rules run lowest number first and the first match wins.`
        : 'No inbound rule matches, so the implicit deny (*) drops it.');
    }
    pass('NACL inbound', `Allowed by ${describeNaclRule(inbound.rule!, inbound.number)}.`);
  } else pass('NACL inbound', 'Default NACL allows all traffic.');

  const sgs = (server.data.securityGroupIds ?? []).map((id) => groups.find((g) => g.id === id)).filter((g): g is SecurityGroup => !!g);
  const sgRule = sgAllowsInbound(sgs, proto, port, client);
  if (!sgRule) return fail('Security Group', `No attached Security Group allows TCP ${port} from ${client}.`);
  pass('Security Group', `Allowed by "${sgRule.description || sgRule.portRange}" (${sgRule.sourceOrDest}). Stateful: the reply is allowed automatically.`);

  if (nacl) {
    // The reply leaves from an ephemeral port toward the client. A stateless NACL needs its own rule for it.
    const blocked = EPHEMERAL_PROBES.map((p) => ({ p, d: evaluateNacl(nacl, 'outbound', proto, p, client) })).find((x) => !x.d.allowed);
    if (blocked) {
      return fail('NACL outbound', blocked.d.rule
        ? `The reply on ephemeral port ${blocked.p} is dropped by ${describeNaclRule(blocked.d.rule, blocked.d.number)}.`
        : `The reply on ephemeral port ${blocked.p} matches no outbound rule, so the implicit deny drops it. NACLs are stateless: allow TCP 1024-65535 outbound.`);
    }
    pass('NACL outbound', 'The reply on ephemeral ports 1024-65535 is allowed out.');
  } else pass('NACL outbound', 'Default NACL allows all traffic.');
  return done();
}

export const traceHttp = (nodes: AppNode[], groups: SecurityGroup[]) => traceFlow(nodes, groups, 'HTTP', CHALLENGE_11_USER_IP, 80);
export const traceSsh = (nodes: AppNode[], groups: SecurityGroup[]) => traceFlow(nodes, groups, 'SSH', CHALLENGE_11_ADMIN_IP, 22);

function result(id: string, label: string, findings: Array<[boolean, string]>): ChallengeCheck {
  return { id, label, passed: findings.every(([ok]) => ok), detail: findings.map(([ok, t]) => `${ok ? '✅' : '❌'} ${t}`).join(' ') };
}

const nodeNacl = (nodes: AppNode[]) => {
  const subnet = nodes.find((n) => n.id === 'web-public-subnet');
  return subnet ? naclRulesFor(nodes, subnet.id) : null;
};

export function checkInboundRuleOrder(nodes: AppNode[]): ChallengeCheck {
  const rules = nodeNacl(nodes);
  const http = rules ? evaluateNacl(rules, 'inbound', 'TCP', 80, CHALLENGE_11_USER_IP) : null;
  const ssh = rules ? evaluateNacl(rules, 'inbound', 'TCP', 22, CHALLENGE_11_ADMIN_IP) : null;
  const say = (name: string, d: ReturnType<typeof evaluateNacl> | null): [boolean, string] =>
    !d ? [true, `${name}: default NACL allows it.`]
      : d.allowed ? [true, `${name}: allowed by ${describeNaclRule(d.rule!, d.number)}.`]
        : [false, d.rule ? `${name}: blocked by ${describeNaclRule(d.rule, d.number)}, which is evaluated before your allow rule. Lowest rule number wins, so remove it or renumber it after the allows.` : `${name}: no inbound rule allows it.`];
  return result('nacl-inbound-order', 'Inbound NACL lets HTTP (80) and SSH (22) through: the blanket deny no longer comes first.', [say('HTTP', http), say('SSH', ssh)]);
}

export function checkEphemeralReturn(nodes: AppNode[]): ChallengeCheck {
  const rules = nodeNacl(nodes);
  const missing = rules ? EPHEMERAL_PROBES.filter((p) => ![CHALLENGE_11_USER_IP, CHALLENGE_11_ADMIN_IP].every((ip) => evaluateNacl(rules, 'outbound', 'TCP', p, ip).allowed)) : [];
  return result('nacl-ephemeral-return', 'Outbound NACL allows ephemeral return ports 1024-65535 (NACLs are stateless).', [
    [missing.length === 0, missing.length === 0 ? 'Return traffic on ephemeral ports can leave the subnet.' : `Outbound rules drop replies on ports like ${missing.join(', ')}. Responses leave from ephemeral ports 1024-65535, and a stateless NACL needs an explicit outbound rule. A Security Group would have allowed them automatically.`],
  ]);
}

export function checkSshScope(nodes: AppNode[], groups: SecurityGroup[]): ChallengeCheck {
  const server = nodes.find((n) => n.id === SERVER_ID);
  const sgs = (server?.data.securityGroupIds ?? []).map((id) => groups.find((g) => g.id === id)).filter((g): g is SecurityGroup => !!g);
  const sshRules = sgs.flatMap((g) => g.rules).filter((r) => r.direction === 'inbound' && (r.protocol === 'TCP' || r.protocol === 'ALL') && !r.sourceSecurityGroupId && portIn(r.portRange, 22));
  const open = sshRules.filter((r) => isOpenToWorld(r.sourceOrDest));
  return result('ssh-least-privilege', `SSH stays restricted to the admin address (${CHALLENGE_11_ADMIN_CIDR}), not 0.0.0.0/0.`, [
    [sshRules.length > 0, sshRules.length > 0 ? 'A Security Group rule for SSH exists.' : 'No Security Group rule allows SSH.'],
    [open.length === 0, open.length === 0 ? 'SSH is not open to the world in the Security Group.' : 'The Security Group opens SSH to 0.0.0.0/0. Leave the admin-only rule; the NACL fix alone is enough.'],
  ]);
}

export function checkEndToEnd(nodes: AppNode[], groups: SecurityGroup[]): ChallengeCheck {
  const traces = [traceHttp(nodes, groups), traceSsh(nodes, groups)];
  return result('traffic-simulation', 'Simulated HTTP and SSH requests reach the server and the replies return.', traces.map((t) => [t.delivered, t.delivered ? `${t.name} from ${t.client}: delivered end to end.` : `${t.name} from ${t.client}: dropped at ${t.droppedAt}.`] as [boolean, string]));
}

export function evaluateChallenge11(nodes: AppNode[], securityGroups: SecurityGroup[]): ChallengeEvaluation {
  const checks = [checkInboundRuleOrder(nodes), checkEphemeralReturn(nodes), checkSshScope(nodes, securityGroups), checkEndToEnd(nodes, securityGroups)];
  const n = checks.filter((c) => c.passed).length;
  return { passed: n === checks.length, score: Math.round((n / checks.length) * 100), checks };
}

export function meterChallenge11(nodes: AppNode[], securityGroups: SecurityGroup[]) {
  return [traceHttp(nodes, securityGroups), traceSsh(nodes, securityGroups)].map((t) => ({
    label: `${t.name} trace`,
    value: t.delivered ? 'Delivered' : `Dropped`,
    detail: t.delivered ? `${t.client} → :${t.port} and back` : `${t.droppedAt}: ${t.steps[t.steps.length - 1].detail}`,
    tone: t.delivered ? ('ok' as const) : ('bad' as const),
  }));
}

export function summarizePacketPath(nodes: AppNode[], groups: SecurityGroup[]) {
  const label = (t: Trace) => (t.delivered ? 'Delivered' : `Dropped at ${t.droppedAt}`);
  const http = traceHttp(nodes, groups);
  const ssh = traceSsh(nodes, groups);
  return { http: label(http), ssh: label(ssh), inbound: checkInboundRuleOrder(nodes).passed ? 'Allows first' : 'Deny first', outbound: checkEphemeralReturn(nodes).passed ? 'Ephemeral allowed' : 'Ephemeral blocked' };
}
