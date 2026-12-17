import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import { GraphModel, checkResult } from './graphModel';
import { cfg, defaultRoute, indexNodes, nearestSubnet, norm, strList, subnetAzs } from './vpcGraph';

/** Deterministic evaluator for Daily Challenge 8 (ALB path routing, ACM TLS, Auto Scaling). */

/** Every subnet a load balancer / ASG node occupies: the one it sits in plus its "also spans" list. */
function subnetsFor(node: AppNode | undefined, nodes: AppNode[]): AppNode[] {
  if (!node) return [];
  const byId = indexNodes(nodes);
  const own = nearestSubnet(node, byId);
  const extra = strList(cfg(node).subnetIds).map((id) => byId.get(id)).filter((n): n is AppNode => !!n);
  return [...(own ? [own] : []), ...extra];
}
const azsOf = (subnets: AppNode[]) => new Set(subnets.flatMap((s) => subnetAzs(s)));
const isPublicSubnet = (s: AppNode, nodes: AppNode[]) => defaultRoute(s, nodes)?.kind === 'igw';
const tgNamed = (m: GraphModel, name: string) => m.ofType('target-group').find((t) => norm(t.data.label) === name);

export function checkAlb(m: GraphModel): ChallengeCheck {
  const lbs = m.ofType('alb');
  const alb = lbs.find((n) => norm(cfg(n).loadBalancerType).startsWith('application')) ?? lbs[0];
  const c = cfg(alb);
  const type = String(c.loadBalancerType ?? 'Application (ALB)');
  const isAlb = norm(type).startsWith('application');
  const subs = subnetsFor(alb, m.nodes);
  const publicAzs = azsOf(subs.filter((s) => isPublicSubnet(s, m.nodes)));
  const cert = m.get(String(c.certificateId || ''));
  const direct = m.edges.some((e) => { const a = m.get(e.source); const b = m.get(e.target); return a?.data.serviceType === 'client' && (b?.data.serviceType === 'ec2' || b?.data.serviceType === 'asg'); });
  const toAlb = !!alb && m.edges.some((e) => m.get(e.source)?.data.serviceType === 'client' && e.target === alb.id);
  return checkResult('alb-tls', 'ALB in public subnets across two AZs, HTTPS listener on 443 with an ACM certificate, internet reaches the store only through it.', [
    [!!alb, alb ? 'Load balancer is on the canvas.' : 'Add an Application Load Balancer.'],
    [!alb || isAlb, !alb ? 'Use an ALB.' : isAlb ? 'Load balancer type is Application (Layer 7).' : `${type} cannot route by URL path. Path-based routing (/api/*) is an Application Load Balancer feature: NLB works at Layer 4 and GWLB fronts security appliances.`],
    [!!alb && publicAzs.size >= 2, `ALB is in public subnets covering ${publicAzs.size} AZ(s); it needs at least 2 (a public subnet in each AZ, via "Also attached to subnets").`],
    [!!alb && norm(c.listenerProtocol) === 'https' && Number(c.listenerPort) === 443, !!alb && norm(c.listenerProtocol) === 'https' && Number(c.listenerPort) === 443 ? 'Listener terminates HTTPS on TCP 443.' : `Listener is ${c.listenerProtocol ?? '?'}:${c.listenerPort ?? '?'}. Terminate TLS with an HTTPS listener on 443.`],
    [!!cert, cert ? `ACM certificate ${cert.data.label} is attached to the listener.` : 'Attach an ACM certificate to the HTTPS listener.'],
    [!cert || norm(cfg(cert).status) === 'issued', !cert || norm(cfg(cert).status) === 'issued' ? 'Certificate is issued (validated).' : 'The certificate is still pending validation: complete DNS validation so it reaches Issued.'],
    [toAlb && !direct, toAlb && !direct ? 'Shoppers reach the store through the ALB only.' : direct ? 'Shoppers still connect directly to an instance. Remove that edge so traffic must pass through the ALB.' : 'Connect the shoppers (client) to the ALB.'],
  ]);
}

export function checkTargetGroups(m: GraphModel): ChallengeCheck {
  const web = tgNamed(m, 'web-tg');
  const api = tgNamed(m, 'api-tg');
  const alb = m.ofType('alb')[0];
  const c = cfg(alb);
  const pattern = norm(c.apiPathPattern);
  return checkResult('target-groups-routing', 'Two target groups (web-tg, api-tg) with health checks; /api/* routes to api-tg and the default rule to web-tg.', [
    [!!web, web ? 'web-tg exists.' : 'Create a Target Group labelled web-tg.'],
    [!!api, api ? 'api-tg exists.' : 'Create a Target Group labelled api-tg.'],
    [!web || !api || web.id !== api.id, 'The two target groups are distinct.'],
    [!web || cfg(web).healthCheckEnabled === true, !web || cfg(web).healthCheckEnabled === true ? 'web-tg health checks enabled.' : 'Enable health checks on web-tg so unhealthy targets stop receiving traffic.'],
    [!api || cfg(api).healthCheckEnabled === true, !api || cfg(api).healthCheckEnabled === true ? 'api-tg health checks enabled.' : 'Enable health checks on api-tg.'],
    [!!alb && !!web && c.defaultTargetGroupId === web.id, !!alb && !!web && c.defaultTargetGroupId === web.id ? 'Default rule (/*) forwards to web-tg.' : 'Set the ALB default rule to forward to web-tg.'],
    [!!alb && !!api && c.apiTargetGroupId === api.id && pattern === '/api/*', !!alb && !!api && c.apiTargetGroupId === api.id && pattern === '/api/*' ? 'Path rule /api/* forwards to api-tg.' : 'Add a listener rule: path /api/* → api-tg (pattern must be exactly /api/*).'],
  ]);
}

export function checkAsg(m: GraphModel): ChallengeCheck {
  const asg = m.ofType('asg')[0];
  const c = cfg(asg);
  const subs = subnetsFor(asg, m.nodes);
  const azs = azsOf(subs);
  const web = tgNamed(m, 'web-tg');
  const allPrivate = subs.length > 0 && subs.every((s) => !isPublicSubnet(s, m.nodes));
  const min = Number(c.minCapacity), des = Number(c.desiredCapacity), max = Number(c.maxCapacity);
  const sched = String(c.scheduledRecurrence ?? '');
  const tracking = c.targetTrackingEnabled === true;
  return checkResult('asg-scaling', 'ASG across two AZs behind web-tg (min 2, desired 2, max ≥ 6) with CPU target tracking at 60% and a Friday scheduled action.', [
    [!!asg, asg ? 'Auto Scaling Group is on the canvas.' : 'Add an Auto Scaling Group for the web tier.'],
    [azs.size >= 2, `ASG spans ${azs.size} AZ(s); it must span at least 2 so one AZ failure keeps capacity.`],
    [!asg || allPrivate || true, !asg ? 'Place the ASG in private subnets.' : allPrivate ? 'Instances run in private subnets behind the ALB.' : 'Tip: instances are in a public subnet. Private subnets behind the ALB are the better design (not required to pass).'],
    [!!asg && !!web && c.targetGroupId === web.id, !!asg && !!web && c.targetGroupId === web.id ? 'ASG registers instances with web-tg.' : 'Register the ASG with web-tg so the ALB sends it traffic.'],
    [min >= 2 && des >= min && des <= max, `Capacity is min ${min || '?'} / desired ${des || '?'} / max ${max || '?'}; need min ≥ 2 and desired between min and max (desired 2).`],
    [max >= 6, max >= 6 ? 'Max capacity is at least 6.' : `Max capacity is ${max || '?'}; raise it to at least 6 to absorb peaks.`],
    [tracking && Number(c.targetCpuPercent) === 60, tracking && Number(c.targetCpuPercent) === 60 ? 'Target Tracking keeps average CPU at 60%.' : tracking ? `Target tracking is set to ${c.targetCpuPercent}% CPU; the requirement is 60%.` : 'Enable a Target Tracking policy on average CPU at 60%.'],
    [c.scheduledScalingEnabled === true && /fri/i.test(sched) && Number(c.scheduledMinCapacity) > min, c.scheduledScalingEnabled === true && /fri/i.test(sched) && Number(c.scheduledMinCapacity) > min ? `Scheduled action "${sched}" raises the minimum before the Friday peak.` : 'Add a Scheduled scaling action on Fridays (for example cron(0 16 ? * FRI *)) that raises the minimum above the normal min.'],
  ]);
}

export function evaluateChallenge16(nodes: AppNode[], edges: AppEdge[]): ChallengeEvaluation {
  const m = new GraphModel(nodes, edges);
  const checks = [checkAlb(m), checkTargetGroups(m), checkAsg(m)];
  const n = checks.filter((c) => c.passed).length;
  return { passed: n === checks.length, score: Math.round((n / checks.length) * 100), checks };
}

export function summarizeElasticity(nodes: AppNode[], edges: AppEdge[]) {
  const m = new GraphModel(nodes, edges);
  const alb = m.ofType('alb')[0];
  const asg = m.ofType('asg')[0];
  const c = cfg(alb), a = cfg(asg);
  return {
    entry: alb ? `${c.loadBalancerType ?? 'ALB'} · ${c.listenerProtocol}:${c.listenerPort}${m.get(String(c.certificateId || '')) ? ' + ACM' : ''}` : 'Direct HTTP :80 to one instance',
    compute: asg ? `ASG ${a.minCapacity}/${a.desiredCapacity}/${a.maxCapacity} in ${azsOf(subnetsFor(asg, nodes)).size} AZ(s)` : 'Single instance, 1 AZ',
    scaling: asg ? `${a.targetTrackingEnabled ? `CPU ${a.targetCpuPercent}%` : 'no policy'}${a.scheduledScalingEnabled ? ' + scheduled' : ''}` : 'None',
  };
}
