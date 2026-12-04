import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import { cfg, norm } from './vpcGraph';

/** Deterministic, pure evaluator for SAA-C03 Challenge 06 (caching, read scaling, DMS CDC). */

const API_ID = 'api-fleet';
const LEGACY_ID = 'legacy-self-managed-db';

export interface Challenge06Context {
  nodes: AppNode[];
  edges: AppEdge[];
}

const byType = (nodes: AppNode[], ...types: string[]) => nodes.filter((n) => types.includes(n.data.serviceType));
const byId = (nodes: AppNode[], id: string) => nodes.find((n) => n.id === id);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function linked(a: AppNode | undefined, b: AppNode | undefined, edges: AppEdge[]) {
  return !!a && !!b && edges.some((e) => (e.source === a.id && e.target === b.id) || (e.source === b.id && e.target === a.id));
}

function result(id: string, label: string, findings: Array<[boolean, string]>): ChallengeCheck {
  return { id, label, passed: findings.every(([ok]) => ok), detail: findings.map(([ok, t]) => `${ok ? '✅' : '❌'} ${t}`).join(' ') };
}

const isRedis = (n: AppNode) => /redis|valkey/.test(norm(cfg(n).engine));
const isHa = (n: AppNode) => cfg(n).multiAz === true || cfg(n).automaticFailover === true;

/** Modern target candidates: Aurora, or an RDS instance that is not the legacy source. */
const targets = (nodes: AppNode[]) => byType(nodes, 'aurora', 'rds').filter((n) => n.id !== LEGACY_ID);
const targetOk = (n: AppNode) => {
  const c = cfg(n);
  const multiAz = c.multiAz === true || String(c.deploymentOption ?? '').startsWith('Multi-AZ');
  return multiAz && num(c.readReplicas) >= 1;
};
const dmsOk = (n: AppNode) => {
  const c = cfg(n);
  return c.cdcEnabled === true && norm(c.replicationType) === 'full-load-and-cdc' && c.sourceEndpoint === true && c.targetEndpoint === true;
};

export function checkElastiCacheLayer({ nodes, edges }: Challenge06Context): ChallengeCheck {
  const label = 'ElastiCache (Redis) with Multi-AZ / automatic failover wired to api-fleet, with cacheEnabled on the app.';
  const api = byId(nodes, API_ID);
  const caches = byType(nodes, 'elasticache');
  const good = caches.find((c) => isRedis(c) && isHa(c) && linked(c, api, edges));
  const any = caches.find((c) => linked(c, api, edges)) ?? caches[0];
  return result('elasticache-layer', label, [
    [!!api, api ? 'api-fleet is present.' : 'api-fleet is missing; use Reset Challenge to restore it.'],
    [caches.length > 0, caches.length ? 'An ElastiCache cluster exists.' : 'Add an ElastiCache cluster.'],
    [!any || isRedis(any), any && !isRedis(any) ? `${any.id} is not Redis/Valkey; Memcached has no replication or failover.` : 'Engine is Redis/Valkey.'],
    [!any || isHa(any), any && !isHa(any) ? `${any.id} needs Multi-AZ or automatic failover.` : 'Multi-AZ / failover is enabled.'],
    [!!good, good ? `${good.id} is connected to api-fleet.` : 'Connect a Redis cache with Multi-AZ/failover to api-fleet.'],
    [cfg(api).cacheEnabled === true, cfg(api).cacheEnabled === true ? 'api-fleet has the cache tier enabled.' : 'Tick "Application uses a cache tier" on api-fleet.'],
  ]);
}

export function checkTargetDatabaseAndReadScaling({ nodes }: Challenge06Context): ChallengeCheck {
  const label = 'Distinct modern target database (Aurora or Multi-AZ RDS) with Multi-AZ and at least 1 read replica.';
  const cands = targets(nodes);
  const good = cands.find(targetOk);
  const first = cands[0];
  return result('target-database', label, [
    [!!byType(nodes, 'rds').find((n) => n.id === LEGACY_ID), 'legacy-self-managed-db is kept as the migration source.'],
    [cands.length > 0, cands.length ? 'A target database distinct from the legacy source exists.' : 'Add Amazon Aurora (or a new Multi-AZ RDS) as the target.'],
    [!first || !!cands.find((n) => cfg(n).multiAz === true || String(cfg(n).deploymentOption ?? '').startsWith('Multi-AZ')), first ? 'Target database is Multi-AZ.' : 'Target must be Multi-AZ.'],
    [!!good, good ? `${good.id} has Multi-AZ and ${num(cfg(good).readReplicas)} read replica(s).` : 'Target needs Multi-AZ and Read replicas of 1 or more.'],
  ]);
}

export function checkDmsFullLoadAndCdc({ nodes, edges }: Challenge06Context): ChallengeCheck {
  const label = 'AWS DMS replication instance with Full Load + CDC, connected to the legacy source and the target.';
  const legacy = byId(nodes, LEGACY_ID);
  const tgts = targets(nodes);
  const dmsNodes = byType(nodes, 'dms');
  const good = dmsNodes.find((d) => dmsOk(d) && linked(d, legacy, edges) && tgts.some((t) => linked(d, t, edges)));
  const d = dmsNodes.find(dmsOk) ?? dmsNodes[0];
  return result('dms-full-load-cdc', label, [
    [dmsNodes.length > 0, dmsNodes.length ? 'A DMS replication instance exists.' : 'Add an AWS DMS replication instance.'],
    [!!d && norm(cfg(d).replicationType) === 'full-load-and-cdc', 'Migration Type is full-load-and-cdc (a bulk load alone leaves the target behind live writes).'],
    [!!d && cfg(d).cdcEnabled === true, 'CDC is enabled so ongoing source changes are replicated until cutover.'],
    [!!d && cfg(d).sourceEndpoint === true && cfg(d).targetEndpoint === true, 'Source and target endpoints are defined.'],
    [!!d && linked(d, legacy, edges), 'DMS is connected to legacy-self-managed-db (source).'],
    [!!d && tgts.some((t) => linked(d, t, edges)), 'DMS is connected to the target database.'],
    [!!good, good ? 'Full Load + CDC pipeline is complete.' : 'Pipeline incomplete.'],
  ]);
}

export function checkEndToEndDataFlow({ nodes, edges }: Challenge06Context): ChallengeCheck {
  const label = 'Clean connectivity: api-fleet to cache and database; source to DMS to target; nothing orphaned.';
  const api = byId(nodes, API_ID);
  const legacy = byId(nodes, LEGACY_ID);
  const cache = byType(nodes, 'elasticache');
  const tgts = targets(nodes);
  const dms = byType(nodes, 'dms');
  const touched = (n: AppNode) => edges.some((e) => e.source === n.id || e.target === n.id);
  const orphans = [...cache, ...tgts, ...dms].filter((n) => !touched(n));
  const dbs = [legacy, ...tgts].filter((n): n is AppNode => !!n);
  return result('end-to-end-flow', label, [
    [cache.some((c) => linked(api, c, edges)), 'api-fleet is connected to the cache.'],
    [dbs.some((d) => linked(api, d, edges)), 'api-fleet is connected to a database for writes and cache misses.'],
    [dms.some((d) => linked(d, legacy, edges) && tgts.some((t) => linked(d, t, edges))), 'Source DB → DMS → target DB path exists.'],
    [orphans.length === 0, orphans.length ? `Disconnected components: ${orphans.map((n) => n.id).join(', ')}.` : 'No orphaned cache, target or DMS components.'],
  ]);
}

export function evaluateChallenge06(nodes: AppNode[], edges: AppEdge[]): ChallengeEvaluation {
  const ctx = { nodes, edges };
  const checks = [checkElastiCacheLayer(ctx), checkTargetDatabaseAndReadScaling(ctx), checkDmsFullLoadAndCdc(ctx), checkEndToEndDataFlow(ctx)];
  const passedCount = checks.filter((c) => c.passed).length;
  return { passed: passedCount === checks.length, score: Math.round((passedCount / checks.length) * 100), checks };
}
