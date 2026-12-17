import { useMemo } from 'react';
import { Plus, Settings2, Trash2 } from 'lucide-react';
import { S3_LIFECYCLE_CLASSES, S3_POLICY_OPTIONS, S3_PROJECT_REGION, S3_VERSIONING_OPTIONS, lifecycleRulesOf } from '../../data/s3Config';
import { AWS_CATALOG, AWS_REGIONS, getAvailabilityZones } from '../../data/awsCatalog';
import { EC2_FAMILY_OPTIONS, EC2_SIZE_OPTIONS, PURCHASING_MODEL_OPTIONS } from '../../data/ec2Pricing';
import { getRegionRates } from '../../data/pricingData';
import { getNodeCostEstimate } from '../../utils/natTraffic';
import { routeTablesIn } from '../../utils/vpcGraph';
import { useArchStore, type AppNode } from '../../store/useArchStore';
import type { AwsServiceType, RouteTableEntry } from '../../types/architecture';
import {
  createDefaultRouteTable,
  formatUsableIpCount,
  getSubnetCidrErrors,
  type SubnetCidrRef,
} from '../../utils/cidrValidator';

type FieldType = 'text' | 'number' | 'select' | 'checkbox' | 'routes' | 'range' | 'nacl-rules' | 'forwarding-rules' | 'string-list' | 'subnet-multi' | 'route-table-multi' | 'az-multi' | 'node-select' | 'lifecycle-rules';

interface ConfigField {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  step?: number;
  min?: number;
  max?: number;
  /** Only render when the node's config already defines this key (scenario-specific fields). */
  onlyIfSet?: boolean;
  /** Hide the field when this returns true for the node's config. */
  hideWhen?: (config: Record<string, any>) => boolean;
  /** For node-select: the service type of the nodes offered as choices. */
  nodeType?: AwsServiceType;
}

const CONFIG_FIELDS: Record<AwsServiceType, ConfigField[]> = {
  vpc: [
    { key: 'cidr', label: 'CIDR Block', type: 'text' },
    { key: 'natGateways', label: 'NAT Gateways', type: 'number', step: 1 },
    { key: 'dataProcessedGb', label: 'NAT Data Processed (GB)', type: 'number' },
  ],
  subnet: [
    { key: 'tier', label: 'Tier', type: 'select', options: ['Public', 'Private'] },
    { key: 'purpose', label: 'Purpose', type: 'select', options: ['General', 'Application', 'Data'] },
    { key: 'cidr', label: 'CIDR Block', type: 'text' },
    { key: 'multiAz', label: 'Multi-AZ subnet (spans several AZs)', type: 'checkbox' },
    { key: 'az', label: 'Availability Zone', type: 'select', hideWhen: (c) => c.multiAz === true },
    { key: 'azs', label: 'Availability Zones covered', type: 'az-multi', hideWhen: (c) => c.multiAz !== true },
    { key: 'mapPublicIpOnLaunch', label: 'Map Public IP on Launch', type: 'checkbox' },
    { key: 'routeTableName', label: 'Route Table Name', type: 'text', onlyIfSet: true },
    { key: 'routeTable', label: 'Route Table', type: 'routes' },
  ],
  igw: [],
  'nat-gateway': [
    { key: 'dataProcessedGb', label: 'Data Processed (GB/mo, manual)', type: 'number' },
    { key: 'deriveTrafficFromWorkloads', label: 'Bill traffic routed from workloads', type: 'checkbox', onlyIfSet: true },
    { key: 'acknowledgeSingleAzNatTradeoff', label: 'Acknowledge single-AZ NAT cost/HA trade-off', type: 'checkbox' },
  ],
  alb: [
    { key: 'scheme', label: 'Scheme', type: 'select', options: ['internet-facing', 'internal'] },
    { key: 'subnetIds', label: 'Also attached to subnets (multi-AZ)', type: 'subnet-multi' },
    { key: 'lcuEstimate', label: 'LCU Estimate', type: 'number', step: 1 },
    { key: 'dataProcessedGb', label: 'Data Processed (GB/mo)', type: 'number' },
    { key: 'loadBalancerType', label: 'Load balancer type', type: 'select', options: ['Application (ALB)', 'Network (NLB)', 'Gateway (GWLB)'], onlyIfSet: true },
    { key: 'listenerProtocol', label: 'Listener protocol', type: 'select', options: ['HTTP', 'HTTPS'], onlyIfSet: true },
    { key: 'listenerPort', label: 'Listener port', type: 'number', step: 1, onlyIfSet: true },
    { key: 'certificateId', label: 'ACM certificate on the listener', type: 'node-select', nodeType: 'acm-certificate', onlyIfSet: true },
    { key: 'defaultTargetGroupId', label: 'Default rule (/*) forwards to', type: 'node-select', nodeType: 'target-group', onlyIfSet: true },
    { key: 'apiPathPattern', label: 'Path rule pattern', type: 'text', onlyIfSet: true },
    { key: 'apiTargetGroupId', label: 'Path rule forwards to', type: 'node-select', nodeType: 'target-group', onlyIfSet: true },
  ],
  vpce: [
    {
      key: 'endpointType',
      label: 'Endpoint Type',
      type: 'select',
      options: ['Gateway (S3/DynamoDB)', 'Interface (PrivateLink)'],
    },
    {
      key: 'targetService',
      label: 'Target Service',
      type: 'select',
      options: ['s3', 'dynamodb', 'sqs', 'secretsmanager', 'ssm'],
    },
    { key: 'associatedRouteTableIds', label: 'Associated route tables (Gateway)', type: 'route-table-multi' },
    { key: 'azCount', label: 'Availability Zones (interfaces)', type: 'number', step: 1 },
    { key: 'dataProcessedGb', label: 'Data Processed (GB/mo, interface)', type: 'number' },
  ],
  cloudfront: [
    { key: 'dataTransferOutGb', label: 'Data Transfer Out (GB)', type: 'number' },
    { key: 'requestsMillions', label: 'HTTPS Requests (millions)', type: 'number' },
    { key: 'wafEnabled', label: 'Enable AWS WAF', type: 'checkbox' },
    {
      key: 'viewerProtocolPolicy',
      label: 'Viewer Protocol Policy',
      type: 'select',
      options: ['allow-all', 'redirect-to-https', 'https-only'],
    },
    { key: 'oacEnabled', label: 'Origin Access Control (OAC) for S3', type: 'checkbox' },
  ],
  ec2: [
    {
      key: 'architecture',
      label: 'Architecture',
      type: 'select',
      options: ['x86_64', 'arm64'],
    },
    {
      key: 'instanceType',
      label: 'Instance Type',
      type: 'select',
      options: [
        't3.micro',
        't3.small',
        't3.medium',
        't3.large',
        't4g.medium',
        'm6i.large',
        'm6i.xlarge',
        'c6i.large',
      ],
    },
    {
      key: 'purchasingOption',
      label: 'Purchasing Option',
      type: 'select',
      options: ['On-Demand', '1-Yr Savings Plan (-28%)'],
    },
    { key: 'instanceFamily', label: 'Instance Family', type: 'select', options: EC2_FAMILY_OPTIONS, onlyIfSet: true },
    { key: 'instanceSize', label: 'Instance Size (used with family)', type: 'select', options: EC2_SIZE_OPTIONS, onlyIfSet: true },
    { key: 'purchasingModel', label: 'Purchasing Model', type: 'select', options: PURCHASING_MODEL_OPTIONS, onlyIfSet: true },
    { key: 'count', label: 'Instance Count', type: 'number', step: 1 },
    { key: 'os', label: 'Operating System', type: 'select', options: ['Linux', 'Windows'] },
    { key: 'rootVolumeGb', label: 'Root EBS Volume (GB, gp3)', type: 'number', step: 1 },
    { key: 'internetEgressGb', label: 'Internet Egress (GB/mo)', type: 'number' },
    { key: 'publicIp', label: 'Assign Public IP', type: 'checkbox' },
    { key: 'osPatchingOwner', label: 'Shared responsibility · who patches the guest OS?', type: 'select', options: ['Not set', 'Customer', 'AWS'] },
    { key: 'guestFirewallOwner', label: 'Shared responsibility · who configures security groups / guest firewall?', type: 'select', options: ['Not set', 'Customer', 'AWS'] },
    { key: 'hypervisorOwner', label: 'Shared responsibility · who manages the hypervisor and host hardware?', type: 'select', options: ['Not set', 'Customer', 'AWS'] },
    { key: 'physicalSecurityOwner', label: 'Shared responsibility · who secures the physical data centre?', type: 'select', options: ['Not set', 'Customer', 'AWS'] },
    { key: 'hardcodedDbPassword', label: 'DB password hardcoded in app config', type: 'checkbox', onlyIfSet: true },
    { key: 'iamRoleAttached', label: 'IAM instance profile attached', type: 'checkbox', onlyIfSet: true },
    { key: 's3TransferGb', label: 'S3 traffic (GB/mo)', type: 'number', onlyIfSet: true },
    { key: 'ddbTransferGb', label: 'DynamoDB traffic (GB/mo)', type: 'number', onlyIfSet: true },
    { key: 'internetGb', label: 'Internet egress via NAT (GB/mo)', type: 'number', onlyIfSet: true },
    { key: 'sshPort22OpenToWorld', label: 'SSH port 22 open to 0.0.0.0/0', type: 'checkbox', onlyIfSet: true },
    { key: 'ssmAgentManaged', label: 'Managed by Systems Manager (SSM)', type: 'checkbox', onlyIfSet: true },
    { key: 'cloudWatchMonitoring', label: 'CloudWatch agent / detailed monitoring', type: 'checkbox', onlyIfSet: true },
    { key: 'cacheEnabled', label: 'Application uses a cache tier', type: 'checkbox', onlyIfSet: true },
    { key: 'readWriteRatio', label: 'Read:write ratio', type: 'text', onlyIfSet: true },
  ],
  asg: [
    {
      key: 'instanceType',
      label: 'Instance Type',
      type: 'select',
      options: ['t3.micro', 't3.small', 't3.medium', 't3.large', 'm6i.large'],
    },
    { key: 'minCapacity', label: 'Min Capacity', type: 'number', step: 1, min: 0 },
    { key: 'desiredCapacity', label: 'Desired Capacity', type: 'number', step: 1, min: 0 },
    { key: 'maxCapacity', label: 'Max Capacity', type: 'number', step: 1, min: 0 },
    { key: 'subnetIds', label: 'Also spans subnets (multi-AZ)', type: 'subnet-multi' },
    { key: 'targetGroupId', label: 'Registers with target group', type: 'node-select', nodeType: 'target-group', onlyIfSet: true },
    { key: 'healthCheckType', label: 'Health check type', type: 'select', options: ['EC2', 'ELB'], onlyIfSet: true },
    { key: 'targetTrackingEnabled', label: 'Target tracking policy (CPU)', type: 'checkbox', onlyIfSet: true },
    { key: 'targetCpuPercent', label: 'Target average CPU (%)', type: 'number', step: 1, onlyIfSet: true },
    { key: 'scheduledScalingEnabled', label: 'Scheduled scaling action', type: 'checkbox', onlyIfSet: true },
    { key: 'scheduledRecurrence', label: 'Schedule (cron)', type: 'text', onlyIfSet: true },
    { key: 'scheduledMinCapacity', label: 'Scheduled min capacity', type: 'number', step: 1, onlyIfSet: true },
    { key: 'rootVolumeGb', label: 'Root Volume (GB)', type: 'number' },
    { key: 'osPatchingOwner', label: 'Shared responsibility · who patches the guest OS?', type: 'select', options: ['Not set', 'Customer', 'AWS'] },
    { key: 'guestFirewallOwner', label: 'Shared responsibility · who configures security groups / guest firewall?', type: 'select', options: ['Not set', 'Customer', 'AWS'] },
    { key: 'hypervisorOwner', label: 'Shared responsibility · who manages the hypervisor and host hardware?', type: 'select', options: ['Not set', 'Customer', 'AWS'] },
    { key: 'physicalSecurityOwner', label: 'Shared responsibility · who secures the physical data centre?', type: 'select', options: ['Not set', 'Customer', 'AWS'] },
  ],
  efs: [
    { key: 'storageGb', label: 'Storage (GB)', type: 'number' },
    { key: 'subnetIds', label: 'Also has mount targets in', type: 'subnet-multi' },
  ],
  lambda: [
    {
      key: 'architecture',
      label: 'Architecture',
      type: 'select',
      options: ['x86_64', 'arm64'],
    },
    { key: 'memoryMb', label: 'Memory (MB)', type: 'number', step: 64 },
    { key: 'ephemeralStorageMb', label: 'Ephemeral Storage (MB)', type: 'number', step: 64, min: 512, max: 10240 },
    { key: 'requestsMillions', label: 'Invocations (millions)', type: 'number' },
    { key: 'avgDurationMs', label: 'Avg Duration (ms)', type: 'number', step: 10 },
    { key: 'idempotencyEnabled', label: 'Idempotency guard (dedupe key)', type: 'checkbox' },
    { key: 'timeoutSec', label: 'Timeout (sec)', type: 'number', step: 1, onlyIfSet: true },
  ],
  api: [
    { key: 'avgLatencyMs', label: 'Avg Request Latency (ms)', type: 'number', step: 10 },
    { key: 'requestsMillions', label: 'Requests (millions/mo)', type: 'number' },
    { key: 'synchronous', label: 'Synchronous request/response', type: 'checkbox' },
  ],
  worker: [
    {
      key: 'instanceType',
      label: 'Worker Instance Type',
      type: 'select',
      options: ['t3.micro', 't3.small', 't3.medium', 't3.large', 'm6i.large'],
    },
    { key: 'count', label: 'Worker Count', type: 'number', step: 1 },
    { key: 'avgProcessingSec', label: 'Avg Processing Time (sec)', type: 'number', step: 1 },
    { key: 'synchronous', label: 'Synchronous direct invocation', type: 'checkbox' },
  ],
  rds: [
    { key: 'engine', label: 'Database Engine', type: 'select', options: ['PostgreSQL', 'MySQL', 'MariaDB'] },
    {
      key: 'instanceClass',
      label: 'Instance Class',
      type: 'select',
      options: ['db.t4g.micro', 'db.t4g.medium', 'db.m6i.large', 'db.r6g.large'],
    },
    {
      key: 'deploymentOption',
      label: 'Deployment Option',
      type: 'select',
      options: ['Single-AZ', 'Multi-AZ DB Instance (2x)', 'Multi-AZ DB Cluster (3x)'],
    },
    { key: 'publiclyAccessible', label: 'Publicly Accessible', type: 'checkbox' },
    { key: 'encryptedAtRest', label: 'Encrypted at rest (KMS)', type: 'checkbox' },
    { key: 'subnetIds', label: 'DB subnet group (also in subnets)', type: 'subnet-multi' },
    { key: 'storageType', label: 'Storage Type', type: 'select', options: ['gp3', 'io2'] },
    { key: 'storageGb', label: 'Allocated Storage (GB)', type: 'number' },
    { key: 'backupRetentionGb', label: 'Backup Storage (GB)', type: 'number' },
    { key: 'readReplicas', label: 'Read replicas', type: 'number', step: 1, min: 0, onlyIfSet: true },
    { key: 'cpuReadUtilizationPct', label: 'Read CPU utilisation (%)', type: 'number', onlyIfSet: true },
  ],
  aurora: [
    { key: 'engine', label: 'Engine', type: 'select', options: ['aurora-mysql', 'aurora-postgresql'] },
    { key: 'instanceClass', label: 'Instance Class', type: 'select', options: ['db.t4g.medium', 'db.r6g.large', 'db.r6g.xlarge'] },
    { key: 'multiAz', label: 'Multi-AZ (replicas in another AZ)', type: 'checkbox' },
    { key: 'readReplicas', label: 'Read replicas', type: 'number', step: 1, min: 0 },
    { key: 'encryptedAtRest', label: 'Encrypted at rest (KMS)', type: 'checkbox' },
    { key: 'storageGb', label: 'Cluster storage (GB)', type: 'number' },
  ],
  dms: [
    { key: 'instanceClass', label: 'Replication Instance Class', type: 'select', options: ['dms.t3.medium', 'dms.c5.large', 'dms.r5.large'] },
    { key: 'replicationType', label: 'Migration Type', type: 'select', options: ['full-load', 'cdc', 'full-load-and-cdc'] },
    { key: 'cdcEnabled', label: 'Change Data Capture (CDC) enabled', type: 'checkbox' },
    { key: 'sourceEndpoint', label: 'Source endpoint defined', type: 'checkbox' },
    { key: 'targetEndpoint', label: 'Target endpoint defined', type: 'checkbox' },
    { key: 'allocatedStorageGb', label: 'Replication storage (GB)', type: 'number' },
  ],
  dynamodb: [
    { key: 'capacityMode', label: 'Capacity Mode', type: 'select', options: ['On-Demand', 'Provisioned'] },
    { key: 'readRequestsMillions', label: 'Read Requests (millions)', type: 'number' },
    { key: 'writeRequestsMillions', label: 'Write Requests (millions)', type: 'number' },
    { key: 'storageGb', label: 'Storage (GB)', type: 'number' },
  ],
  'route53-resolver-endpoint': [
    { key: 'direction', label: 'Direction', type: 'select', options: ['inbound', 'outbound'] },
    { key: 'vpcId', label: 'VPC ID (logical)', type: 'text' },
    { key: 'subnetIds', label: 'ENIs in subnets (pick 2+ AZs)', type: 'subnet-multi' },
    { key: 'allowedSourceCidr', label: 'Allowed Source CIDR (DNS)', type: 'text' },
    { key: 'forwardingRules', label: 'Forwarding Rules (outbound)', type: 'forwarding-rules' },
  ],
  nacl: [
    { key: 'attachedSubnetId', label: 'Attached Subnet ID', type: 'text' },
    { key: 'rules', label: 'NACL Rules', type: 'nacl-rules' },
  ],
  'onprem-host': [
    { key: 'privateIp', label: 'Private IP', type: 'text' },
    { key: 'services', label: 'Services (comma-separated)', type: 'text' },
    { key: 'forwardsDnsFor', label: 'Forwards DNS For Domain', type: 'text' },
  ],
  client: [{ key: 'platform', label: 'Platform', type: 'text' }],
  'iam-user': [
    { key: 'hasStaticAccessKeys', label: 'Has static access keys (AKIA…)', type: 'checkbox' },
    {
      key: 'policy',
      label: 'Attached Policy',
      type: 'select',
      options: ['None', 'AdministratorAccess', 'PowerUserAccess', 'ReadOnlyAccess', 'Scoped: user-prefixed S3 read/write'],
    },
    { key: 'groupId', label: 'Member of IAM group', type: 'node-select', nodeType: 'iam-group', onlyIfSet: true },
  ],
  'iam-role': [
    {
      key: 'roleType',
      label: 'Role Type (trust policy)',
      type: 'select',
      options: ['Web Identity (Cognito)', 'EC2 Instance Profile', 'Service role'],
    },
    {
      key: 'policy',
      label: 'Permissions Policy',
      type: 'select',
      options: [
        'AdministratorAccess',
        'PowerUserAccess',
        'ReadOnlyAccess',
        'Scoped: user-prefixed S3 read/write',
        'Scoped: Secrets Manager + KMS decrypt',
        'Scoped: s3:PutObject on prod-db-backups/*',
      ],
    },
  ],
  'cognito-user-pool': [
    { key: 'monthlyActiveUsers', label: 'Monthly Active Users', type: 'number', step: 1000 },
    { key: 'mfaRequired', label: 'Require MFA', type: 'checkbox' },
  ],
  'cognito-identity-pool': [{ key: 'allowUnauthenticated', label: 'Allow unauthenticated identities', type: 'checkbox' }],
  waf: [
    { key: 'managedRuleGroups', label: 'Managed Rule Groups', type: 'number', step: 1, min: 0 },
    { key: 'rateBasedRule', label: 'Rate-based rule', type: 'checkbox' },
    { key: 'sqliManagedRules', label: 'AWS Managed SQL injection rule group', type: 'checkbox', onlyIfSet: true },
    { key: 'customStringMatchBlock', label: 'Custom string-match block rule', type: 'checkbox', onlyIfSet: true },
    { key: 'requestsMillions', label: 'Requests inspected (millions/mo)', type: 'number' },
  ],
  'secrets-manager': [
    { key: 'secretCount', label: 'Secrets', type: 'number', step: 1, min: 0 },
    { key: 'autoRotation', label: 'Automatic rotation', type: 'checkbox' },
    { key: 'rotationDays', label: 'Rotation interval (days)', type: 'number', step: 1, min: 1 },
  ],
  kms: [
    { key: 'keyType', label: 'Key Type', type: 'select', options: ['Customer managed (CMK)', 'AWS managed'] },
    { key: 'keyRotation', label: 'Automatic key rotation', type: 'checkbox' },
  ],
  'iam-root': [
    { key: 'mfaEnabled', label: 'MFA enabled on the root user', type: 'checkbox' },
    { key: 'usedForDailyAdmin', label: 'Used for daily administration', type: 'checkbox' },
    { key: 'hasAccessKeys', label: 'Has root access keys', type: 'checkbox' },
  ],
  'iam-group': [
    { key: 'policy', label: 'Attached Policy', type: 'select', options: ['None','AdministratorAccess','AmazonS3FullAccess','AmazonEC2FullAccess','Custom: S3 read/write on app buckets','Custom: EC2 start/stop/describe'] },
  ],
  'target-group': [
    { key: 'protocol', label: 'Protocol', type: 'select', options: ['HTTP','HTTPS','TCP'] },
    { key: 'port', label: 'Port', type: 'number', step: 1 },
    { key: 'healthCheckEnabled', label: 'Health checks enabled', type: 'checkbox' },
    { key: 'healthCheckPath', label: 'Health check path', type: 'text' },
  ],
  'acm-certificate': [
    { key: 'domainName', label: 'Domain name', type: 'text' },
    { key: 'status', label: 'Status', type: 'select', options: ['Pending validation','Issued'] },
  ],
  'shield': [
    { key: 'tier', label: 'Tier', type: 'select', options: ['Standard','Advanced'] },
  ],
  'guardduty': [
    { key: 'enabled', label: 'Enabled', type: 'checkbox' },
  ],
  'inspector': [
    { key: 'enabled', label: 'Enabled', type: 'checkbox' },
  ],
  'detective': [
    { key: 'enabled', label: 'Enabled', type: 'checkbox' },
  ],
  'macie': [
    { key: 'enabled', label: 'Enabled', type: 'checkbox' },
    { key: 'targetBucketId', label: 'Monitored S3 bucket', type: 'node-select', nodeType: 's3' },
  ],
  'rekognition': [
    { key: 'feature', label: 'Feature', type: 'select', options: ['Label detection','Content moderation','Face detection'] },
    { key: 'imagesThousands', label: 'Images (thousands/mo)', type: 'number' },
  ],
  'textract': [
    { key: 'feature', label: 'Feature', type: 'select', options: ['Detect text only','Forms & Tables (AnalyzeDocument)','Expense (invoices)'] },
    { key: 'pagesThousands', label: 'Pages (thousands/mo)', type: 'number' },
  ],
  'comprehend': [
    { key: 'feature', label: 'Feature', type: 'select', options: ['Entity recognition','Sentiment analysis','PII detection','Key phrases'] },
    { key: 'unitsMillions', label: 'Text units (millions/mo)', type: 'number' },
  ],
  'transcribe': [
    { key: 'piiRedaction', label: 'PII redaction', type: 'checkbox' },
    { key: 'audioMinutesThousands', label: 'Audio (thousand minutes/mo)', type: 'number' },
  ],
  'polly': [
    { key: 'engine', label: 'Engine', type: 'select', options: ['Standard','Neural'] },
  ],
  'lex': [
    { key: 'channel', label: 'Channel', type: 'select', options: ['Chat','Voice'] },
  ],
  'kendra': [
    { key: 'edition', label: 'Edition', type: 'select', options: ['Developer','Enterprise'] },
  ],
  'sagemaker': [
    { key: 'mode', label: 'Mode', type: 'select', options: ['Custom model training','Inference endpoint'] },
    { key: 'trainingHours', label: 'Training hours/mo', type: 'number' },
  ],
  'vpc-peering': [
    { key: 'requesterVpcId', label: 'Requester VPC ID', type: 'text' },
    { key: 'accepterVpcId', label: 'Accepter VPC ID', type: 'text' },
    { key: 'status', label: 'Status', type: 'select', options: ['active', 'pending-acceptance'] },
  ],

  elasticache: [
    { key: 'engine', label: 'Engine', type: 'select', options: ['Valkey / Redis', 'Memcached'] },
    {
      key: 'nodeType',
      label: 'Node Type',
      type: 'select',
      options: ['cache.t4g.micro', 'cache.t4g.medium', 'cache.r6g.large'],
    },
    { key: 'numNodes', label: 'Number of Nodes', type: 'number', step: 1 },
    { key: 'multiAz', label: 'Multi-AZ', type: 'checkbox' },
    { key: 'automaticFailover', label: 'Automatic failover', type: 'checkbox' },
  ],
  ebs: [
    { key: 'volumeType', label: 'Volume Type', type: 'select', options: ['gp3', 'io2', 'st1'] },
    { key: 'sizeGb', label: 'Volume Size (GB)', type: 'number' },
    { key: 'iops', label: 'Provisioned IOPS', type: 'number', step: 100 },
    { key: 'throughputMbps', label: 'Throughput (MB/s)', type: 'range', step: 1, min: 125, max: 1000 },
    { key: 'deleteOnTermination', label: 'Delete on instance termination', type: 'checkbox', onlyIfSet: true },
    { key: 'encrypted', label: 'Encrypted', type: 'checkbox', onlyIfSet: true },
    { key: 'kmsKeyId', label: 'KMS key', type: 'node-select', nodeType: 'kms', onlyIfSet: true },
  ],
  'ebs-snapshot': [
    { key: 'storageGb', label: 'Snapshot size (GB)', type: 'number' },
  ],
  'instance-store': [
    { key: 'sizeGb', label: 'Size (GB)', type: 'number' },
    { key: 'deviceType', label: 'Device type', type: 'select', options: ['NVMe SSD', 'HDD'] },
  ],
  s3: [
    { key: 'storageClass', label: 'Storage Class', type: 'select', options: ['Standard', 'Standard-IA'] },
    { key: 'storageGb', label: 'Stored Data (GB)', type: 'number' },
    { key: 'putRequestsThousands', label: 'PUT Requests (thousands)', type: 'number' },
    { key: 'getRequestsThousands', label: 'GET/SELECT Requests (thousands)', type: 'number' },
    { key: 'internetEgressGb', label: 'Internet Egress (GB/mo)', type: 'number' },
    { key: 'publicAccessBlock', label: 'Block Public Access', type: 'checkbox' },
    {
      key: 'bucketPolicy',
      label: 'Bucket Policy',
      type: 'select',
      options: S3_POLICY_OPTIONS,
    },
    { key: 'encryption', label: 'Encryption at Rest', type: 'select', options: ['none', 'SSE-S3', 'SSE-KMS'] },
    { key: 'kmsKeyId', label: 'KMS key (SSE-KMS)', type: 'node-select', nodeType: 'kms', onlyIfSet: true },
    { key: 'bucketRegion', label: 'Bucket Region', type: 'select', options: [S3_PROJECT_REGION, ...Object.keys(AWS_REGIONS)], onlyIfSet: true },
    { key: 'staticWebsiteHosting', label: 'Static website hosting', type: 'checkbox', onlyIfSet: true },
    { key: 'versioning', label: 'Bucket Versioning', type: 'select', options: S3_VERSIONING_OPTIONS, onlyIfSet: true },
    { key: 'replicationDestinationId', label: 'Replicate to (Cross-Region Replication)', type: 'node-select', nodeType: 's3', onlyIfSet: true },
    { key: 'lifecycleRules', label: 'Lifecycle transitions', type: 'lifecycle-rules', onlyIfSet: true },
  ],
  'customer-gateway': [
    { key: 'onPremCidr', label: 'On-premises CIDR', type: 'text' },
    { key: 'publicIp', label: 'Public IP of the router', type: 'text' },
  ],
  'vpn-gateway': [
    { key: 'gatewayType', label: 'Gateway Type', type: 'select', options: ['Virtual Private Gateway', 'Transit Gateway'] },
    { key: 'vpnConnected', label: 'Site-to-Site VPN connection active', type: 'checkbox' },
    { key: 'ipsecEncrypted', label: 'IPsec tunnels (encrypted)', type: 'checkbox' },
    { key: 'propagateRoutes', label: 'Route propagation enabled', type: 'checkbox' },
    { key: 'dataTransferGb', label: 'Data transferred (GB/mo)', type: 'number' },
  ],
  cloudwatch: [
    { key: 'alarmsEnabled', label: 'Alarms enabled', type: 'checkbox' },
    { key: 'logAggregationEnabled', label: 'Log aggregation (CloudWatch Logs)', type: 'checkbox' },
    { key: 'alarmCount', label: 'Alarms', type: 'number', step: 1, min: 0 },
    { key: 'logIngestGb', label: 'Log ingestion (GB/mo)', type: 'number' },
  ],
  eventbridge: [
    { key: 'rules', label: 'Rules', type: 'number', step: 1, min: 0 },
    { key: 'eventsMillions', label: 'Custom events (millions/mo)', type: 'number' },
  ],
  'step-functions': [
    { key: 'workflowType', label: 'Workflow Type', type: 'select', options: ['STANDARD', 'EXPRESS'] },
    { key: 'retryPolicyEnabled', label: 'Retry policy on task states', type: 'checkbox' },
    { key: 'catchFallbackEnabled', label: 'Catch / fallback transitions', type: 'checkbox' },
    { key: 'executionsMillions', label: 'Executions (millions/mo)', type: 'number' },
    { key: 'statesPerExecution', label: 'State transitions per execution', type: 'number', step: 1, min: 1 },
    { key: 'avgDurationSec', label: 'Avg execution duration (sec)', type: 'number', step: 1 },
  ],
  sns: [
    { key: 'topicType', label: 'Topic Type', type: 'select', options: ['Standard', 'FIFO'] },
    { key: 'publishesMillions', label: 'Publishes (millions/mo)', type: 'number' },
  ],
  sqs: [
    { key: 'queueType', label: 'Queue Type', type: 'select', options: ['Standard', 'FIFO'] },
    {
      key: 'queueRole',
      label: 'Queue Role',
      type: 'select',
      options: ['Primary', 'Dead-Letter Queue'],
    },
    { key: 'visibilityTimeoutSec', label: 'Visibility Timeout (sec)', type: 'number', step: 1, min: 0 },
    { key: 'maxReceiveCount', label: 'Max Receive Count (redrive)', type: 'number', step: 1, min: 1, max: 10 },
    { key: 'requestsMillions', label: 'Requests (millions)', type: 'number' },
  ],
};

const fieldClass =
  'w-full rounded-md border border-line-strong bg-surface-2 px-2 py-1.5 text-xs text-ink outline-none focus:border-accent';
const ROUTE_TARGETS = ['local', 'igw', 'nat-gw', 'vpce'];

function findParentVpc(nodes: AppNode[], nodeId: string): AppNode | undefined {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  let current = byId.get(nodeId);
  const visited = new Set<string>();

  while (current?.parentId && !visited.has(current.parentId)) {
    visited.add(current.parentId);
    const parent = byId.get(current.parentId);
    if (!parent) return undefined;
    if (parent.data.serviceType === 'vpc') return parent;
    current = parent;
  }
  return undefined;
}

function normalizeRoutes(value: unknown): RouteTableEntry[] {
  if (!Array.isArray(value)) return createDefaultRouteTable('Public');
  return value
    .filter((route): route is Record<string, unknown> => typeof route === 'object' && route !== null)
    .map((route) => ({
      destination: String(route.destination ?? ''),
      target: String(route.target ?? 'igw'),
    }));
}

interface RouteTableEditorProps {
  routes: RouteTableEntry[];
  /** IDs of gateways / peering connections on the canvas that a route can point at. */
  gatewayTargets: string[];
  onChange: (routes: RouteTableEntry[]) => void;
}

function RouteTableEditor({ routes, gatewayTargets, onChange }: RouteTableEditorProps) {
  const updateRoute = (index: number, patch: Partial<RouteTableEntry>) =>
    onChange(routes.map((route, i) => (i === index ? { ...route, ...patch } : route)));

  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[10px] text-ink-5">
        <span>Route Table</span>
        <button
          type="button"
          className="flex items-center gap-1 rounded border border-line-strong px-1.5 py-0.5 text-accent-hover hover:border-accent"
          onClick={() => onChange([...routes, { destination: '', target: 'igw' }])}
        >
          <Plus size={10} /> Add route
        </button>
      </div>
      <div className="space-y-1.5">
        {routes.map((route, index) => (
          <div key={index} className="grid grid-cols-[minmax(0,1fr)_6.5rem_auto] items-center gap-1.5">
            <input
              className={`${fieldClass} min-w-0`}
              value={route.destination}
              placeholder="0.0.0.0/0"
              aria-label={`Route ${index + 1} destination CIDR`}
              onChange={(event) => updateRoute(index, { destination: event.target.value })}
            />
            <select
              className={`${fieldClass} min-w-0`}
              value={route.target}
              aria-label={`Route ${index + 1} target`}
              onChange={(event) => updateRoute(index, { target: event.target.value })}
            >
              {[...new Set([...ROUTE_TARGETS, ...gatewayTargets, route.target].filter(Boolean))].map((target) => (
                <option key={target} value={target}>
                  {target}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="rounded border border-line-strong p-1.5 text-ink-4 hover:border-danger hover:text-danger"
              aria-label={`Remove route ${index + 1}`}
              onClick={() => onChange(routes.filter((_, i) => i !== index))}
            >
              <Trash2 size={11} />
            </button>
          </div>
        ))}
        {routes.length === 0 && <p className="text-[10px] text-ink-6">No routes configured.</p>}
      </div>
    </div>
  );
}

function normalizeStringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v)).filter(Boolean);
  if (typeof value === 'string') return value.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}

function normalizeForwardingRules(value: unknown): Array<{ id: string; domainName: string; targetIps: string }> {
  if (!Array.isArray(value)) return [];
  return value
    .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
    .map((r, i) => ({
      id: String(r.id ?? `fr-${i + 1}`),
      domainName: String(r.domainName ?? ''),
      targetIps: Array.isArray(r.targetIps) ? r.targetIps.join(', ') : String(r.targetIps ?? ''),
    }));
}

function normalizeNaclRules(value: unknown): Array<{ id: string; ruleNumber?: number; direction: 'inbound' | 'outbound'; protocol: 'TCP' | 'UDP' | 'TCP/UDP' | 'ALL'; portRange: string; cidr: string; action: 'ALLOW' | 'DENY'; description?: string }> {
  if (!Array.isArray(value)) return [];
  return value
    .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
    .map((r, i) => ({
      id: String(r.id ?? `nacl-${i + 1}`),
      ruleNumber: Number.isFinite(Number(r.ruleNumber)) && r.ruleNumber !== '' && r.ruleNumber != null ? Number(r.ruleNumber) : undefined,
      direction: r.direction === 'outbound' ? 'outbound' : 'inbound',
      protocol: (['TCP', 'UDP', 'TCP/UDP', 'ALL'].includes(String(r.protocol)) ? String(r.protocol) : 'TCP/UDP') as any,
      portRange: String(r.portRange ?? 'ALL'),
      cidr: String(r.cidr ?? '0.0.0.0/0'),
      action: r.action === 'DENY' ? 'DENY' : 'ALLOW',
      description: r.description ? String(r.description) : '',
    }));
}

function ForwardingRulesEditor({ rules, onChange }: { rules: Array<{ id: string; domainName: string; targetIps: string }>; onChange: (rules: Array<{ id: string; domainName: string; targetIps: string }>) => void }) {
  const update = (index: number, patch: Partial<{ id: string; domainName: string; targetIps: string }>) =>
    onChange(rules.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[10px] text-ink-5">
        <span>Forwarding Rules</span>
        <button type="button" className="flex items-center gap-1 rounded border border-line-strong px-1.5 py-0.5 text-accent-hover hover:border-accent"
          onClick={() => onChange([...rules, { id: `fr-${Date.now().toString(36)}`, domainName: '', targetIps: '' }])}>
          <Plus size={10} /> Add rule
        </button>
      </div>
      <div className="space-y-2">
        {rules.map((rule, index) => (
          <div key={rule.id || index} className="rounded border border-line-strong/60 bg-surface-2 p-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[9px] text-ink-5">Rule {index + 1}</span>
              <button type="button" className="rounded border border-line-strong p-1 text-ink-4 hover:border-danger hover:text-danger" aria-label={`Remove forwarding rule ${index + 1}`} onClick={() => onChange(rules.filter((_, i) => i !== index))}><Trash2 size={10} /></button>
            </div>
            <input className={`${fieldClass} min-w-0`} value={rule.domainName} placeholder="corp.corpgrid.internal" aria-label={`Forwarding rule ${index + 1} domain`} onChange={(e) => update(index, { domainName: e.target.value })} />
            <input className={`${fieldClass} min-w-0`} value={rule.targetIps} placeholder="192.168.10.50" aria-label={`Forwarding rule ${index + 1} target IPs`} onChange={(e) => update(index, { targetIps: e.target.value })} />
            <div className="text-[9px] text-ink-6">Domain and target DNS IP(s), comma-separated.</div>
          </div>
        ))}
        {rules.length === 0 && <p className="text-[10px] text-ink-6">No forwarding rules configured.</p>}
      </div>
    </div>
  );
}

function LifecycleRulesEditor({ rules, onChange }: { rules: Array<{ id: string; storageClass: string; days: number }>; onChange: (rules: Array<{ id: string; storageClass: string; days: number }>) => void }) {
  const update = (index: number, patch: Partial<{ storageClass: string; days: number }>) => onChange(rules.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[10px] text-ink-5">
        <span>Lifecycle transitions (from S3 Standard)</span>
        <button type="button" className="flex items-center gap-1 rounded border border-line-strong px-1.5 py-0.5 text-accent-hover hover:border-accent"
          onClick={() => onChange([...rules, { id: `lc-${Date.now().toString(36)}`, storageClass: 'Standard-IA', days: Math.max(0, ...rules.map((r) => r.days)) + 30 }])}>
          <Plus size={10} /> Add transition
        </button>
      </div>
      <div className="space-y-1.5">
        {rules.map((rule, index) => (
          <div key={rule.id} className="flex items-center gap-1.5 rounded border border-line-strong/60 bg-surface-2 p-1.5">
            <span className="text-[9px] text-ink-5">After</span>
            <input type="number" min={0} className={`${fieldClass} w-16`} value={rule.days} aria-label={`Lifecycle transition ${index + 1} days`} onChange={(e) => update(index, { days: Number(e.target.value) })} />
            <span className="text-[9px] text-ink-5">days →</span>
            <select className={`${fieldClass} min-w-0 flex-1`} value={rule.storageClass} aria-label={`Lifecycle transition ${index + 1} storage class`} onChange={(e) => update(index, { storageClass: e.target.value })}>
              {S3_LIFECYCLE_CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <button type="button" className="rounded border border-line-strong p-1 text-ink-4 hover:border-danger hover:text-danger" aria-label={`Remove lifecycle transition ${index + 1}`} onClick={() => onChange(rules.filter((_, i) => i !== index))}><Trash2 size={10} /></button>
          </div>
        ))}
        {rules.length === 0 && <p className="text-[10px] text-ink-6">No transitions: objects stay in S3 Standard forever.</p>}
      </div>
    </div>
  );
}

function NaclRulesEditor({ rules, onChange }: { rules: Array<{ id: string; ruleNumber?: number; direction: 'inbound' | 'outbound'; protocol: 'TCP' | 'UDP' | 'TCP/UDP' | 'ALL'; portRange: string; cidr: string; action: 'ALLOW' | 'DENY'; description?: string }>; onChange: (rules: any[]) => void }) {
  const update = (index: number, patch: any) => onChange(rules.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[10px] text-ink-5">
        <span>NACL Rules (stateless)</span>
        <button type="button" className="flex items-center gap-1 rounded border border-line-strong px-1.5 py-0.5 text-accent-hover hover:border-accent"
          onClick={() => onChange([...rules, { id: `nacl-${Date.now().toString(36)}`, ruleNumber: Math.max(0, ...rules.map((r, i) => r.ruleNumber ?? (i + 1) * 100)) + 10, direction: 'inbound', protocol: 'TCP/UDP', portRange: '53', cidr: '192.168.10.0/24', action: 'ALLOW', description: '' }])}>
          <Plus size={10} /> Add rule
        </button>
      </div>
      <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
        {rules.map((rule, index) => (
          <div key={rule.id || index} className="rounded border border-line-strong/60 bg-surface-2 p-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-[9px] text-ink-5">
                Rule #
                <input type="number" min={1} max={32766} className={`${fieldClass} w-20`} value={rule.ruleNumber ?? ''} placeholder={String((index + 1) * 100)} aria-label={`NACL rule ${index + 1} number`} onChange={(e) => update(index, { ruleNumber: e.target.value === '' ? undefined : Number(e.target.value) })} />
                <span className="text-ink-6">lowest is evaluated first</span>
              </label>
              <button type="button" className="rounded border border-line-strong p-1 text-ink-4 hover:border-danger hover:text-danger" aria-label={`Remove NACL rule ${index + 1}`} onClick={() => onChange(rules.filter((_, i) => i !== index))}><Trash2 size={10} /></button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <select className={fieldClass} value={rule.direction} onChange={(e) => update(index, { direction: e.target.value })} aria-label={`NACL rule ${index+1} direction`}>
                <option value="inbound">inbound</option><option value="outbound">outbound</option>
              </select>
              <select className={fieldClass} value={rule.action} onChange={(e) => update(index, { action: e.target.value })} aria-label={`NACL rule ${index+1} action`}>
                <option value="ALLOW">ALLOW</option><option value="DENY">DENY</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <select className={fieldClass} value={rule.protocol} onChange={(e) => update(index, { protocol: e.target.value })} aria-label={`NACL rule ${index+1} protocol`}>
                <option value="TCP">TCP</option><option value="UDP">UDP</option><option value="TCP/UDP">TCP/UDP</option><option value="ALL">ALL</option>
              </select>
              <input className={fieldClass} value={rule.portRange} placeholder="53 or 1024-65535 or ALL" aria-label={`NACL rule ${index+1} port range`} onChange={(e) => update(index, { portRange: e.target.value })} />
            </div>
            <input className={fieldClass} value={rule.cidr} placeholder="192.168.10.0/24" aria-label={`NACL rule ${index+1} CIDR`} onChange={(e) => update(index, { cidr: e.target.value })} />
            <input className={fieldClass} value={rule.description || ''} placeholder="Description (optional)" aria-label={`NACL rule ${index+1} description`} onChange={(e) => update(index, { description: e.target.value })} />
          </div>
        ))}
        {rules.length === 0 && <p className="text-[10px] text-ink-6">No NACL rules configured.</p>}
      </div>
    </div>
  );
}

function SubnetMultiSelect({
  label,
  selected,
  candidates,
  ownSubnetId,
  onChange,
}: {
  label: string;
  selected: string[];
  candidates: AppNode[];
  ownSubnetId?: string;
  onChange: (ids: string[]) => void;
}) {
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id]);
  return (
    <div>
      <span className="mb-1 block text-[10px] text-ink-5">{label}</span>
      <div className="space-y-1 rounded-md border border-line-strong/60 bg-surface/40 p-2">
        {candidates.map((subnet) => {
          const own = subnet.id === ownSubnetId;
          return (
            <label key={subnet.id} className="flex cursor-pointer items-center gap-2 text-[11px] text-ink-3">
              <input
                type="checkbox"
                className="h-3.5 w-3.5 accent-accent"
                checked={own || selected.includes(subnet.id)}
                disabled={own}
                onChange={() => toggle(subnet.id)}
              />
              <span className="min-w-0 flex-1 truncate">{subnet.data.label}</span>
              <span className="shrink-0 font-mono text-[9px] text-ink-5">
                {String(subnet.data.config.az ?? '')} · {String(subnet.data.config.tier ?? '')}
              </span>
              {own && <span className="shrink-0 text-[9px] text-ink-5">(placed here)</span>}
            </label>
          );
        })}
        {candidates.length === 0 && <p className="text-[10px] text-ink-6">No subnets in this VPC yet.</p>}
      </div>
    </div>
  );
}

function RouteTableMultiSelect({
  label,
  selected,
  tables,
  onChange,
}: {
  label: string;
  selected: string[];
  tables: ReturnType<typeof routeTablesIn>;
  onChange: (ids: string[]) => void;
}) {
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id]);
  return (
    <div>
      <span className="mb-1 block text-[10px] text-ink-5">{label}</span>
      <div className="space-y-1 rounded-md border border-line-strong/60 bg-surface/40 p-2">
        {tables.map((table) => (
          <label key={table.id} className="flex cursor-pointer items-center gap-2 text-[11px] text-ink-3">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 accent-accent"
              checked={selected.includes(table.id)}
              onChange={() => toggle(table.id)}
            />
            <span className="min-w-0 flex-1 truncate font-mono">{table.label}</span>
            <span className="shrink-0 text-[9px] text-ink-5">
              {table.subnets.map((subnet) => subnet.data.label).join(', ')}
            </span>
          </label>
        ))}
        {tables.length === 0 && <p className="text-[10px] text-ink-6">Drop this endpoint inside a VPC to pick route tables.</p>}
      </div>
    </div>
  );
}

interface NodeConfigFieldsProps {
  node: AppNode;
  onUpdateConfig: (nodeId: string, configPatch: Record<string, any>) => void;
  onUpdateLabel: (nodeId: string, label: string) => void;
}

export default function NodeConfigFields({ node, onUpdateConfig, onUpdateLabel }: NodeConfigFieldsProps) {
  const region = useArchStore((s) => s.region);
  const prices = useArchStore((s) => s.prices);
  const nodes = useArchStore((s) => s.nodes);
  const rates = useMemo(() => getRegionRates(region, prices), [region, prices]);
  const estimate = useMemo(
    () => getNodeCostEstimate(node, nodes, rates),
    [node, nodes, rates]
  );

  const serviceType = node.data.serviceType;
  const config = node.data.config;
  const isSubnet = serviceType === 'subnet';
  const parentVpc = useMemo(() => findParentVpc(nodes, node.id), [nodes, node.id]);
  const azOptions = useMemo(() => getAvailabilityZones(region), [region]);
  const vpcSubnets = useMemo(() => {
    const ownVpc = findParentVpc(nodes, node.id);
    return nodes.filter(
      (candidate) =>
        candidate.data.serviceType === 'subnet' && findParentVpc(nodes, candidate.id)?.id === ownVpc?.id
    );
  }, [nodes, node.id]);
  const gatewayTargets = useMemo(
    () =>
      nodes
        .filter((candidate) => ['igw', 'nat-gateway', 'vpc-peering', 'vpn-gateway'].includes(candidate.data.serviceType))
        .map((candidate) => candidate.id),
    [nodes]
  );
  const vpcRouteTables = useMemo(() => {
    const ownVpc = findParentVpc(nodes, node.id);
    return ownVpc ? routeTablesIn(ownVpc.id, nodes) : [];
  }, [nodes, node.id]);
  const ownSubnetId = useMemo(() => {
    const byId = new Map(nodes.map((candidate) => [candidate.id, candidate]));
    let cursor = node.parentId ? byId.get(node.parentId) : undefined;
    while (cursor) {
      if (cursor.data.serviceType === 'subnet') return cursor.id;
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    return undefined;
  }, [nodes, node.parentId]);
  const isDlqQueue =
    serviceType === 'sqs' &&
    (config.queueRole === 'Dead-Letter Queue' ||
      config.isDlq === true ||
      /dlq|dead[\s-]?letter/i.test(node.id) ||
      /dlq|dead[\s-]?letter/i.test(node.data.label));
  const dlqCandidates = useMemo(() => {
    if (serviceType !== 'sqs') return [];
    return nodes.filter(
      (candidate) =>
        candidate.id !== node.id &&
        candidate.data.serviceType === 'sqs' &&
        (candidate.data.config?.queueRole === 'Dead-Letter Queue' ||
          candidate.data.config?.isDlq === true ||
          /dlq|dead[\s-]?letter/i.test(candidate.id) ||
          /dlq|dead[\s-]?letter/i.test(candidate.data.label))
    );
  }, [nodes, node.id, serviceType]);

  const subnetValidation = useMemo(() => {
    if (!isSubnet) return null;
    const cidr = String(config.cidr ?? '');
    const vpcCidr = parentVpc ? String(parentVpc.data.config.cidr ?? '') : null;
    const siblings: SubnetCidrRef[] = nodes
      .filter(
        (candidate) =>
          candidate.id !== node.id &&
          candidate.data.serviceType === 'subnet' &&
          findParentVpc(nodes, candidate.id)?.id === parentVpc?.id
      )
      .map((candidate) => ({
        id: candidate.id,
        cidr: String(candidate.data.config.cidr ?? ''),
        label: candidate.data.label,
      }));

    return {
      usable: formatUsableIpCount(cidr),
      errors: getSubnetCidrErrors(cidr, vpcCidr, siblings),
    };
  }, [nodes, node.id, config.cidr, parentVpc, isSubnet]);

  const updateField = (key: string, value: any) => {
    if (isSubnet && key === 'multiAz') {
      const zones = azOptions;
      const first = String(config.az || zones[0] || '');
      if (value) {
        const second = zones.find((z) => z !== first);
        onUpdateConfig(node.id, { multiAz: true, azs: [first, second].filter(Boolean) });
      } else {
        const azs: string[] = Array.isArray(config.azs) ? config.azs : [];
        onUpdateConfig(node.id, { multiAz: false, az: azs[0] ?? first });
      }
      return;
    }
    if (isSubnet && key === 'tier') {
      const tier = value === 'Public' ? 'Public' : 'Private';
      onUpdateConfig(node.id, {
        tier,
        mapPublicIpOnLaunch: tier === 'Public',
        routeTable: createDefaultRouteTable(
          tier,
          parentVpc ? String(parentVpc.data.config.cidr || '') : undefined
        ),
      });
      return;
    }
    if (serviceType === 'rds' && key === 'deploymentOption') {
      onUpdateConfig(node.id, { deploymentOption: value, multiAz: String(value).startsWith('Multi-AZ') });
      return;
    }
    onUpdateConfig(node.id, { [key]: value });
  };

  return (
    <>
      <div>
        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-ink-5">
          Display Name
        </label>
        <input
          className={fieldClass}
          value={node.data.label}
          onChange={(event) => onUpdateLabel(node.id, event.target.value)}
        />
        <div className="mt-2 flex items-center gap-2 text-[10px] text-ink-5">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: AWS_CATALOG[serviceType].color }}
          />
          {AWS_CATALOG[serviceType].name}
          <span className="ml-auto font-mono">{node.id}</span>
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wide text-ink-4">
          <Settings2 size={12} /> Configuration
        </div>
        <div className="space-y-3 rounded-lg border border-line bg-surface-2/40 p-3">
          {CONFIG_FIELDS[serviceType].length === 0 && (
            <p className="text-[10px] leading-relaxed text-ink-5">
              No settings required. Drop this gateway inside a VPC to attach it.
            </p>
          )}
          {CONFIG_FIELDS[serviceType].map((field) => {
            if (field.hideWhen?.(config)) return null;
            if (field.type === 'az-multi') {
              const selected: string[] = Array.isArray(config.azs) ? config.azs : [];
              return (
                <div key={field.key} className="space-y-1">
                  <span className="block text-[10px] text-ink-5">{field.label}</span>
                  {azOptions.map((zone) => (
                    <label key={zone} className="flex items-center justify-between gap-2 text-xs text-ink-3">
                      {zone}
                      <input
                        type="checkbox"
                        checked={selected.includes(zone)}
                        onChange={(event) => {
                          const next = event.target.checked ? [...selected, zone] : selected.filter((z) => z !== zone);
                          const ordered = azOptions.filter((z) => next.includes(z));
                          onUpdateConfig(node.id, { azs: ordered, az: ordered[0] ?? config.az });
                        }}
                        className="h-4 w-4 accent-accent"
                      />
                    </label>
                  ))}
                  <span className="block text-[10px] leading-relaxed text-ink-5">
                    A diagram shorthand: real AWS needs one subnet per AZ. Use it for an ALB or Auto Scaling group that spans AZs.
                  </span>
                </div>
              );
            }
            if (
              serviceType === 'vpce' &&
              String(config.endpointType).startsWith('Gateway') &&
              (field.key === 'azCount' || field.key === 'dataProcessedGb')
            ) {
              return null;
            }
            if (
              serviceType === 'vpce' &&
              field.key === 'associatedRouteTableIds' &&
              !String(config.endpointType).startsWith('Gateway')
            ) {
              return null;
            }

            let value = config[field.key];
            if (serviceType === 'rds' && field.key === 'deploymentOption' && value == null) {
              value = config.multiAz ? 'Multi-AZ DB Instance (2x)' : 'Single-AZ';
            }
            if (serviceType === 'ebs' && field.key === 'throughputMbps' && value == null) {
              value = 125;
            }

            if (field.type === 'routes') {
              return (
                <RouteTableEditor
                  key={field.key}
                  gatewayTargets={gatewayTargets}
                  routes={normalizeRoutes(value)}
                  onChange={(routes) => onUpdateConfig(node.id, { routeTable: routes })}
                />
              );
            }

            if (field.onlyIfSet && value === undefined) return null;

            if (field.type === 'route-table-multi') {
              return (
                <RouteTableMultiSelect
                  key={field.key}
                  label={field.label}
                  selected={Array.isArray(value) ? value.map(String) : []}
                  tables={vpcRouteTables}
                  onChange={(ids) => onUpdateConfig(node.id, { associatedRouteTableIds: ids })}
                />
              );
            }

            if (field.type === 'subnet-multi') {
              const selectedIds = Array.isArray(value) ? value.map(String) : [];
              return (
                <SubnetMultiSelect
                  key={field.key}
                  label={field.label}
                  selected={selectedIds}
                  candidates={vpcSubnets}
                  ownSubnetId={ownSubnetId}
                  onChange={(ids) => onUpdateConfig(node.id, { subnetIds: ids })}
                />
              );
            }

            if (field.type === 'node-select') {
              const choices = nodes.filter((n) => n.id !== node.id && n.data.serviceType === field.nodeType);
              return (
                <label key={field.key} className="block space-y-1">
                  <span className="block text-[10px] text-ink-5">{field.label}</span>
                  <select className={fieldClass} value={String(value ?? '')} onChange={(e) => updateField(field.key, e.target.value)}>
                    <option value="">None</option>
                    {choices.map((n) => <option key={n.id} value={n.id}>{n.data.label}</option>)}
                  </select>
                </label>
              );
            }

            if (field.type === 'lifecycle-rules') {
              return (
                <LifecycleRulesEditor key={field.key} rules={lifecycleRulesOf(value)} onChange={(rules) => updateField(field.key, rules)} />
              );
            }

            if (field.type === 'forwarding-rules') {
              return (
                <ForwardingRulesEditor
                  key={field.key}
                  rules={normalizeForwardingRules(value)}
                  onChange={(rules) => onUpdateConfig(node.id, { forwardingRules: rules })}
                />
              );
            }

            if (field.type === 'nacl-rules') {
              return (
                <NaclRulesEditor
                  key={field.key}
                  rules={normalizeNaclRules(value)}
                  onChange={(rules) => onUpdateConfig(node.id, { rules })}
                />
              );
            }

            if (field.type === 'checkbox') {
              return (
                <label key={field.key} className="flex items-center justify-between gap-2 text-xs text-ink-3">
                  {field.label}
                  <input
                    type="checkbox"
                    checked={Boolean(value)}
                    onChange={(event) => updateField(field.key, event.target.checked)}
                    className="h-4 w-4 accent-accent"
                  />
                </label>
              );
            }

            if (field.type === 'select') {
              const isAzField = isSubnet && field.key === 'az';
              const currentAz = String(value ?? '');
              const options = isAzField
                ? currentAz && !azOptions.includes(currentAz)
                  ? [currentAz, ...azOptions]
                  : azOptions
                : (field.options ?? []);

              return (
                <label key={field.key} className="block">
                  <span className="mb-1 block text-[10px] text-ink-5">{field.label}</span>
                  <select
                    className={fieldClass}
                    value={isAzField ? (currentAz || String(value ?? '')) : String(value ?? options[0] ?? '')}
                    onChange={(event) => updateField(field.key, event.target.value)}
                  >
                    {options.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                  {isAzField && currentAz && !azOptions.includes(currentAz) && (
                    <span className="mt-1 block text-[10px] text-warning">
                      AZ belongs to a different region than {region}.
                    </span>
                  )}
                </label>
              );
            }

            if (field.type === 'range') {
              const numericValue = Number(value ?? field.min ?? 0);
              return (
                <label key={field.key} className="block">
                  <span className="mb-1 flex items-center justify-between text-[10px] text-ink-5">
                    <span>{field.label}</span>
                    <span className="font-mono text-ink-3">{numericValue} MB/s</span>
                  </span>
                  <input
                    className="w-full accent-accent"
                    type="range"
                    min={field.min}
                    max={field.max}
                    step={field.step ?? 1}
                    value={numericValue}
                    onChange={(event) => updateField(field.key, Number(event.target.value))}
                  />
                  <div className="mt-0.5 flex justify-between text-[9px] text-ink-6">
                    <span>{field.min} (included)</span>
                    <span>{field.max}</span>
                  </div>
                </label>
              );
            }

            const isCsvArrayField = (serviceType === 'route53-resolver-endpoint' && (field.key === 'subnetIds' || field.key === 'azs'))
              || (serviceType === 'onprem-host' && field.key === 'services');
            const displayValue = isCsvArrayField
              ? (Array.isArray(value) ? value.join(', ') : String(value ?? ''))
              : (value ?? '');

            return (
              <div key={field.key}>
                <label className="block">
                  <span className="mb-1 block text-[10px] text-ink-5">{field.label}</span>
                  <input
                    className={fieldClass}
                    type={field.type === 'number' ? 'number' : 'text'}
                    step={field.step}
                    min={field.min}
                    max={field.max}
                    value={displayValue as any}
                    onChange={(event) => {
                      if (field.type === 'number') {
                        updateField(field.key, Number(event.target.value));
                        return;
                      }
                      if (isCsvArrayField) {
                        updateField(field.key, normalizeStringList(event.target.value));
                        return;
                      }
                      updateField(field.key, event.target.value);
                    }}
                  />
                </label>
                {isSubnet && field.key === 'cidr' && subnetValidation && (
                  <div className="mt-1 text-[10px]">
                    <span className={subnetValidation.errors.length ? 'text-ink-4' : 'text-success-ink/80'}>
                      {subnetValidation.usable}
                    </span>
                    {subnetValidation.errors.map((error) => (
                      <span key={error} className="mt-0.5 block text-danger">
                        ⚠ {error}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {serviceType === 'sqs' && !isDlqQueue && (
            <div className="rounded-md border border-line-strong/60 bg-surface/40 p-2">
              <label className="block">
                <span className="mb-1 block text-[10px] text-ink-5">Dead-Letter Queue (redrive target)</span>
                <select
                  className={fieldClass}
                  value={String(config.dlqId ?? '')}
                  onChange={(event) => onUpdateConfig(node.id, { dlqId: event.target.value })}
                >
                  <option value="">Not configured</option>
                  {dlqCandidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.data.label}
                    </option>
                  ))}
                </select>
              </label>
              <p className="mt-1 text-[9px] leading-relaxed text-ink-5">
                Add an SQS queue, set its Queue Role to Dead-Letter Queue, then select it here or draw a
                Redrive edge between the two queues.
              </p>
            </div>
          )}

          {serviceType === 'sqs' && isDlqQueue && (
            <p className="rounded-md border border-warning/30 bg-warning/10 p-2 text-[10px] leading-relaxed text-warning-ink">
              This node is a Dead-Letter Queue. Its redrive threshold is configured on the primary queue
              that points at it.
            </p>
          )}
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wide text-ink-4">
          AWS Billing Breakdown ({region})
        </div>
        <div className="space-y-1.5 rounded-lg border border-success/20 bg-success/5 p-3 text-[11px]">
          {estimate.lineItems.map((item, index) => (
            <div key={index} className="flex items-start justify-between gap-3 text-ink-4">
              <span className="min-w-0 leading-snug" title={item.label}>
                {item.label}
              </span>
              <span className="shrink-0 font-mono text-success-ink">${item.amount.toFixed(2)}</span>
            </div>
          ))}
          <div className="flex justify-between border-t border-success/20 pt-2 font-semibold text-success-ink">
            <span>Monthly total</span>
            <span className="font-mono">${estimate.monthly.toFixed(2)}</span>
          </div>
        </div>
      </div>
    </>
  );
}
