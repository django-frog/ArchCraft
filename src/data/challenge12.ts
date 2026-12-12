import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_12_ID = 'daily-04-persistent-storage-cross-az-shared-fs';

export const CHALLENGE_12_METADATA = {
  id: CHALLENGE_12_ID,
  title: 'Day 4: Persistent Storage, Cross-AZ Migration & Shared File Systems',
  domain: 'Design Resilient Architectures (Storage)',
  difficulty: 'Intermediate',
  estimatedTime: '15–20 mins',
  sourcePattern:
    'An application has three storage flaws. Two web servers in different Availability Zones need one shared, writable /uploads directory, but it sits on an ephemeral Instance Store. The database needs persistent high-IOPS block storage that survives instance termination. And the data on an existing EBS volume in us-east-1a has to be copied to a new volume in us-east-1b, even though EBS volumes cannot be attached across AZs.',
} as const;

export const CHALLENGE_12_SYMPTOMS = [
  { title: 'Uploads Vanish', text: 'The /uploads directory lives on web-1\'s Instance Store. It is lost when the instance stops or fails, and web-2 in us-east-1b cannot see it at all.' },
  { title: 'Database Has No Durable Disk', text: 'db-server has no persistent block volume. Its data would not survive termination, and nothing guarantees the volume is kept when the instance is deleted.' },
  { title: 'Data Stuck in One AZ', text: 'legacy-data-vol holds production data in us-east-1a. An EBS volume is locked to its AZ, so it cannot simply be attached to an instance in us-east-1b.' },
] as const;

export const CHALLENGE_12_GOALS = [
  'Shared uploads: replace the Instance Store with Amazon EFS that has mount targets in both us-east-1a and us-east-1b, and connect it to web-1 and web-2.',
  'Database storage: attach a persistent EBS volume (gp3 or io2) in us-east-1a to db-server with "Delete on instance termination" turned off.',
  'Cross-AZ copy: model EBS volume → EBS Snapshot → new EBS volume placed in us-east-1b.',
] as const;

export const CHALLENGE_12_HINTS = [
  { tier: 'Tier 1 · Pick the right storage type', text: 'Instance Store is physically attached and ephemeral. EBS is a network block volume that attaches to one instance at a time inside one AZ. EFS is a shared NFS file system that many instances across AZs mount at once. Shared /uploads across two AZs points to EFS.' },
  { tier: 'Tier 2 · AZs and attachment', text: 'Drop an EFS into subnet-1a and use "Also has mount targets in" to add subnet-1b, then draw an edge from each web server to it. Add an EBS volume inside subnet-1a (same AZ as the database), draw an edge from db-server to it and clear "Delete on instance termination". EBS cannot cross AZs, so never link one volume to instances in both AZs.' },
  { tier: 'Tier 3 · Snapshot, then restore', text: 'Snapshots are regional. Add an EBS Snapshot, draw legacy-data-vol → snapshot, then add a new EBS volume inside subnet-1b and draw snapshot → new volume. That is the supported way to move EBS data between AZs (or Regions).' },
] as const;

export function createChallenge12Scenario(): ChallengeScenarioGraph {
  const subnet = (id: string, label: string, az: string, cidr: string, x: number): AppNode => ({
    id, type: 'containerNode', parentId: 'storage-vpc', extent: 'parent', position: { x, y: 70 }, style: { width: 420, height: 520 },
    data: {
      label, serviceType: 'subnet', securityGroupIds: [],
      config: { tier: 'Private', purpose: 'Application', cidr, az, multiAz: false, azs: [], mapPublicIpOnLaunch: false, routeTable: [{ destination: '10.30.0.0/16', target: 'local' }] },
    },
  });
  const ec2 = (id: string, parentId: string, y: number, notes: string): AppNode => ({
    id, type: 'serviceNode', parentId, extent: 'parent', position: { x: 40, y },
    data: { label: id, serviceType: 'ec2', securityGroupIds: [], config: { ...AWS_CATALOG.ec2.defaultConfig, instanceType: 'm6i.large', count: 1 }, notes },
  });
  const nodes: AppNode[] = [
    { id: 'storage-vpc', type: 'containerNode', position: { x: 40, y: 40 }, style: { width: 920, height: 640 }, data: { label: 'storage-vpc', serviceType: 'vpc', securityGroupIds: [], config: { cidr: '10.30.0.0/16', natGateways: 0, dataProcessedGb: 0 } } },
    subnet('subnet-1a', 'subnet-1a', 'us-east-1a', '10.30.1.0/24', 20),
    subnet('subnet-1b', 'subnet-1b', 'us-east-1b', '10.30.2.0/24', 470),
    ec2('web-1', 'subnet-1a', 60, 'Linux web server in us-east-1a. Serves and stores uploads.'),
    ec2('web-2', 'subnet-1b', 60, 'Linux web server in us-east-1b. Must read and write the same /uploads.'),
    ec2('db-server', 'subnet-1a', 220, 'Relational database host. Needs durable high-IOPS block storage.'),
    {
      id: 'uploads-instance-store', type: 'serviceNode', parentId: 'subnet-1a', extent: 'parent', position: { x: 220, y: 60 },
      data: { label: 'uploads-instance-store', serviceType: 'instance-store', securityGroupIds: [], config: { ...AWS_CATALOG['instance-store'].defaultConfig }, notes: '/uploads lives here today. Ephemeral and attached to web-1 only.' },
    },
    {
      id: 'legacy-data-vol', type: 'serviceNode', parentId: 'subnet-1a', extent: 'parent', position: { x: 220, y: 380 },
      data: { label: 'legacy-data-vol', serviceType: 'ebs', securityGroupIds: [], config: { ...AWS_CATALOG.ebs.defaultConfig, sizeGb: 200 }, notes: 'Existing production data in us-east-1a. Must be copied to us-east-1b.' },
    },
  ];
  const edges: AppEdge[] = [
    { id: 'e-web1-store', source: 'web-1', target: 'uploads-instance-store', type: 'smoothstep', data: { protocol: 'Local', port: '', label: '/uploads' } },
  ];
  return { projectName: 'Storage Migration — EBS, EFS & Snapshots', region: 'us-east-1', nodes, edges, securityGroups: [] };
}
