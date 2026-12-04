import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_06_ID = 'saa-06-db-scaling-caching-dms-migration';

export const CHALLENGE_06_METADATA = {
  id: CHALLENGE_06_ID,
  title: 'Read Bottleneck & Zero-Downtime Cutover: Caching, Read Scaling & DMS CDC',
  domain: 'Design High-Performing Architectures (Domain 3) & Design Resilient Architectures (Domain 1)',
  difficulty: 'Intermediate-Advanced',
  estimatedTime: '20–25 mins',
  sourcePattern:
    'Inspired by AWS database scaling, ElastiCache caching and AWS DMS Full Load + CDC migration patterns: offload read-heavy traffic with ElastiCache, scale reads and failover with Aurora replicas, and migrate from a legacy database to a managed target with minimal downtime using a DMS replication instance, source/target endpoints and CDC.',
} as const;

export const CHALLENGE_06_SYMPTOMS = [
  { title: 'Read-Heavy Database Saturation', text: '85% of queries are repeated catalog reads and session lookups hitting the single source database directly, driving CPU/IOPS near exhaustion and increasing read latency.' },
  { title: 'No In-Memory Caching Tier', text: 'Repeated hot-key reads and ephemeral session/rate-limit state lack an ElastiCache (Redis) layer with Multi-AZ failover.' },
  { title: 'Single-Instance Failure & Read Contention', text: 'The legacy database runs as a single non-replicated instance with zero read replicas and no automatic failover.' },
  { title: 'Multi-Hour Downtime Risk on Cutover', text: 'A naive snapshot-and-restore or offline dump-and-load migration requires taking writes offline for hours while bulk data copies.' },
  { title: 'Missing Continuous Replication (CDC)', text: 'Without an AWS DMS Replication Instance, source/target endpoints and a Full Load + CDC task capturing ongoing changes from source binary logs, the target database drifts behind live writes prior to cutover.' },
] as const;

export const CHALLENGE_06_GOALS = [
  'Cache tier: add an ElastiCache Redis cluster (Multi-AZ or automatic failover) connected to api-fleet, and tick "Application uses a cache tier" on api-fleet.',
  'Target database: add a distinct modern target (Amazon Aurora MySQL, or a Multi-AZ RDS) with Multi-AZ on and at least 1 read replica. Keep api-fleet and legacy-self-managed-db.',
  'Migration: add an AWS DMS replication instance set to full-load-and-cdc with CDC enabled and both endpoints defined, connected to legacy-self-managed-db (source) and the target database (target).',
  'Clean wiring: api-fleet connects to the cache and to a database; every new cache, target and DMS component is connected, with nothing orphaned.',
] as const;

export const CHALLENGE_06_HINTS = [
  { tier: 'Tier 1 · Cache the hot reads', text: 'Add an ElastiCache node, set Engine to Valkey / Redis, tick Multi-AZ and Automatic failover, and connect it to api-fleet. Then tick "Application uses a cache tier" on api-fleet.' },
  { tier: 'Tier 2 · Resilient target with read scaling', text: 'Add Amazon Aurora (engine aurora-mysql), tick Multi-AZ and set Read replicas to 1 or more. Connect api-fleet to it so the application can use it after cutover.' },
  { tier: 'Tier 3 · DMS Full Load + CDC', text: 'Add an AWS DMS node, set Migration Type to full-load-and-cdc, tick CDC enabled plus Source and Target endpoint defined. Connect legacy-self-managed-db to DMS and DMS to the Aurora target.' },
] as const;

export function createChallenge06Scenario(): ChallengeScenarioGraph {
  const nodes: AppNode[] = [
    {
      id: 'api-fleet', type: 'serviceNode', position: { x: 60, y: 220 },
      data: {
        label: 'api-fleet', serviceType: 'ec2', securityGroupIds: [],
        config: { ...AWS_CATALOG.ec2.defaultConfig, instanceType: 't3.large', count: 4, readWriteRatio: '85:15', cacheEnabled: false },
        notes: 'CatalogPulse API. Sends every catalog read, session lookup and write straight to the database.',
      },
    },
    {
      id: 'legacy-self-managed-db', type: 'serviceNode', position: { x: 460, y: 220 },
      data: {
        label: 'legacy-self-managed-db', serviceType: 'rds', securityGroupIds: [],
        config: {
          ...AWS_CATALOG.rds.defaultConfig, engine: 'MySQL', instanceClass: 'db.m6i.large', deploymentOption: 'Single-AZ',
          multiAz: false, readReplicas: 0, cpuReadUtilizationPct: 92,
        },
        notes: 'Single non-replicated MySQL instance at 92% read CPU.',
      },
    },
  ];
  const edges: AppEdge[] = [
    { id: 'e-api-legacy', source: 'api-fleet', target: 'legacy-self-managed-db', type: 'smoothstep', animated: true, data: { protocol: 'TCP', port: '3306', label: 'All reads, sessions and writes' } },
  ];
  return { projectName: 'CatalogPulse — Read Scaling & Migration', region: 'us-east-1', nodes, edges, securityGroups: [] };
}
