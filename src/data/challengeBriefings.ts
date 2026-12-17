/** Plain-language mission briefings shown at the top of every challenge. */

export interface ChallengeBriefing {
  /** One-line headline: who is in trouble. */
  headline: string;
  /** Who the customer is and what they run today. */
  situation: string;
  /** What is going wrong, in business terms. */
  problem: string;
  /** What the learner has to deliver. */
  mission: string;
}

export const CHALLENGE_BRIEFINGS: Record<string, ChallengeBriefing> = {
  'saa-01-elastic-web-evolution': {
    headline: 'ShopStream goes down every time it gets popular',
    situation: 'ShopStream is a fast-growing online shop. Everything runs on one public server in a single Availability Zone, with the MySQL database and the uploaded images on the same machine.',
    problem: 'Flash sales overload the server, a single zone failure would take the whole shop and its data offline, and the database and SSH are open to the internet.',
    mission: 'Evolve it into a resilient, elastic, secure web tier: spread across two AZs behind a load balancer, auto-scaled, with state moved to RDS and S3 and locked-down security groups.',
  },
  'saa-02-hybrid-dns-reachability': {
    headline: 'Cloud and office cannot find each other by name',
    situation: 'CorpGrid runs an on-premises network (192.168.10.0/24) and an AWS VPC (10.20.0.0/16) that should behave like one network, including private DNS names in both directions.',
    problem: 'Packets are dropped between the two networks, nobody can resolve the other side\'s private names, and the DNS setup has a single point of failure and overly open firewalls.',
    mission: 'Restore routing, build two-way DNS resolution with Route 53 Resolver, make it Multi-AZ, and tighten the security groups and NACLs without breaking return traffic.',
  },
  'saa-03-event-driven-decoupling': {
    headline: 'A traffic spike melts the order system',
    situation: 'Checkout goes through an order API that hands work straight to the inventory-lock, invoice-PDF and analytics workers and waits for them to finish.',
    problem: 'Slow tasks like PDF generation make checkout time out during spikes, clients retry and multiply the load, nothing buffers the burst and one bad message can fail over and over.',
    mission: 'Decouple the pipeline: publish to SNS, fan out to one SQS queue per worker, align visibility timeouts and add dead-letter queues so each consumer scales and fails on its own.',
  },
  'saa-04-nat-vpc-endpoint-cost-optimization': {
    headline: 'A $4,000 NAT Gateway bill nobody can explain',
    situation: 'DataPulse processes tens of terabytes a month and writes it to S3 and DynamoDB from private workers in two AZs, all through one NAT Gateway.',
    problem: 'Every gigabyte to S3 and DynamoDB pays NAT processing fees, and workers in the other AZ also pay cross-AZ transfer to reach the NAT.',
    mission: 'Cut the bill without breaking internet access: add Gateway VPC endpoints for S3 and DynamoDB and fix the NAT layout so traffic stays in its own AZ.',
  },
  'saa-05-edge-identity-federation-security': {
    headline: 'MediaVault shipped fast and left the doors open',
    situation: 'MediaVault is a web and mobile media portal launched in a hurry, using static IAM keys, a publicly readable S3 bucket and an API origin anyone can hit directly.',
    problem: 'A leaked access key means full account takeover, content can be scraped straight from S3, and the origin has no WAF or secrets protection.',
    mission: 'Replace static keys with Cognito and temporary STS credentials, serve content through CloudFront with OAC and WAF, and keep secrets in Secrets Manager with KMS.',
  },
  'saa-06-db-scaling-caching-dms-migration': {
    headline: 'The catalog database is drowning in reads',
    situation: 'CatalogPulse runs a self-managed MySQL database that answers 85% repeated reads and is close to 92% CPU. It has to move to a managed engine.',
    problem: 'Hot reads hit the database directly, there is no cache or read scaling, and the migration plan would mean downtime.',
    mission: 'Add an ElastiCache layer, move to an Aurora target with read replicas and migrate with DMS full load plus CDC so the cutover has minimal downtime.',
  },
  'saa-07-serverless-workflows-idempotency-step-functions': {
    headline: 'PayFlow can charge a customer twice',
    situation: 'PayFlow processes orders through a chain of Lambda functions that call each other directly and retry on failure.',
    problem: 'Chained synchronous Lambdas waste compute and spread failures, and retries or duplicate webhooks can run the charge step more than once.',
    mission: 'Route events through EventBridge, orchestrate the steps with Step Functions (retry and catch), add idempotency to ingest and charge, and park failures in a dead-letter queue.',
  },
  'saa-08-hybrid-vpn-ssm-cloudwatch-ops': {
    headline: 'FleetWatch is blind, exposed and unencrypted',
    situation: 'FleetWatch connects a branch office (172.16.0.0/16) to AWS (10.80.0.0/16) and manages servers through a public bastion host.',
    problem: 'There is no encrypted tunnel between the sites, SSH port 22 is open to the world, and nobody gets alerted when something breaks.',
    mission: 'Bring up a Site-to-Site VPN, replace the bastion and open SSH with Systems Manager Session Manager, and add CloudWatch metrics, logs and alarms.',
  },
  'daily-01-multi-az-fault-isolation-eu-residency': {
    headline: 'A German fintech must stay in Frankfurt and survive a data-centre failure',
    situation: 'A startup is deploying a web application for German customers. EU rules say their data must stay in Frankfurt, and the app must stay up if one data centre fails.',
    problem: 'The workspace is in us-east-1, everything sits in one Availability Zone, and the team has the Shared Responsibility Model backwards.',
    mission: 'Switch to eu-central-1, run compute in two AZs and set who owns what on each EC2 instance: you patch the OS, AWS secures the hypervisor and the building.',
  },
  'daily-02-right-sizing-ec2-families-purchasing-models': {
    headline: 'Three workloads, one oversized On-Demand bill',
    situation: 'A streaming platform runs a 24/7 web portal, a nightly video transcoding job that can resume if interrupted, and an in-memory session store.',
    problem: 'All three use an unconfigured instance family at full On-Demand price, so the bill is far over budget.',
    mission: 'Pick the right family and purchasing model for each workload and get the monthly cost under $700 without putting the portal or the session store on Spot.',
  },
  'daily-03-silent-packet-drop-sg-vs-nacl': {
    headline: 'The web server is up, but nobody can reach it',
    situation: 'A public EC2 web server runs Apache on port 80 in a public subnet with a correct route to the Internet Gateway and a correct Security Group.',
    problem: 'Users time out on HTTP and admins cannot SSH. The packets are being dropped silently, and nothing is logged.',
    mission: 'Find the culprit in the subnet\'s Network ACL, fix rule order and the missing return ports, and pass the simulated HTTP and SSH traffic test.',
  },
  'daily-04-persistent-storage-cross-az-shared-fs': {
    headline: 'Uploads vanish, the database disk is fragile and data is stuck in one zone',
    situation: 'Two web servers in different AZs share uploads, a database needs a durable disk, and an old EBS volume holds production data in us-east-1a.',
    problem: 'Uploads live on ephemeral Instance Store, the database has no persistent volume and the data cannot simply be attached in us-east-1b.',
    mission: 'Share uploads with EFS across both AZs, give the database a persistent EBS volume that survives termination, and clone the old volume into us-east-1b through a snapshot.',
  },
  'daily-05-hardened-s3-hosting-crr-lifecycle': {
    headline: 'One bucket must be public, the other locked down, replicated and cheap',
    situation: 'Two S3 buckets in eu-west-1 start unconfigured: one serves public website assets, the other holds compliance audit logs. An empty bucket waits in eu-central-1.',
    problem: 'The website returns 403, the audit logs are exposed and unversioned, there is no disaster recovery copy and everything stays in S3 Standard forever.',
    mission: 'Publish the assets read-only, make the audit logs private, version and replicate them to eu-central-1, and tier old logs to Standard-IA and Deep Archive.',
  },
  'daily-06-iam-least-privilege-no-hardcoded-keys': {
    headline: 'Root has no MFA, four engineers have personal permissions and a backup job runs on leaked-by-design keys',
    situation: 'A security review of the AWS account found the root user used for daily admin work, four engineers (ali, omar, sara, mona) with permissions attached directly, and an EC2 backup worker storing IAM user access keys on disk.',
    problem: 'One phished root password means total loss, access drifts user by user, and the long-lived keys never expire and can leak through snapshots and images.',
    mission: 'Turn on root MFA and stop using it, move the engineers into Developers and Operations groups with scoped policies, and replace the backup keys with an EC2 role that can only s3:PutObject to prod-db-backups.',
  },
  'daily-07-two-tier-public-private-vpc-nat': {
    headline: 'The backend servers are on the public internet just so they can download patches',
    situation: 'A VPC (10.0.0.0/16) has one public subnet holding both web servers and backend app servers, with a single route table sending everything to the Internet Gateway.',
    problem: 'The backend is directly reachable from the internet, everything lives in one AZ, and there is no private path out for OS and security updates.',
    mission: 'Build two public and two private subnets across two AZs, keep the web tier public, move the backend to private subnets that reach the internet only through a NAT Gateway placed in a public subnet.',
  },
  'daily-08-alb-path-routing-tls-auto-scaling': {
    headline: 'The store runs on one server over plain HTTP and falls over every Friday',
    situation: 'A web store is a single EC2 instance serving the website and its API over unencrypted HTTP straight from the internet.',
    problem: 'Customer traffic is not encrypted, one instance in one AZ is a single point of failure, and Friday peaks overload it.',
    mission: 'Put an ALB with an ACM certificate in front, route /api/* to api-tg and the rest to web-tg, and run the web tier in an Auto Scaling Group over two AZs that scales on 60% CPU and on a Friday schedule.',
  },
  'daily-09-defense-in-depth-waf-kms-secrets-detection': {
    headline: 'A working production stack with no layers of defense',
    situation: 'A public ALB sends traffic to EC2 instances in private subnets that talk to an RDS database, and an S3 bucket holds customer PII.',
    problem: 'There is no web application firewall, the DB password is hardcoded, storage is unencrypted and nothing detects or investigates attacks.',
    mission: 'Add WAF and Shield at the edge, Cognito and rotating Secrets Manager credentials, a customer managed KMS key with Macie on the PII bucket, and GuardDuty, Inspector and Detective.',
  },
  'daily-10-ai-support-document-pipeline': {
    headline: 'Unsafe avatars, hand-typed invoices and angry callers nobody hears',
    situation: 'Three S3 buckets collect user avatars, scanned PDF invoices and support call recordings, and an escalation queue waits for urgent complaints.',
    problem: 'Avatars are published unchecked, finance retypes invoices and call audio with customer PII is never analysed.',
    mission: 'Wire managed AI services only: Rekognition moderation for avatars, Textract for invoices, and Transcribe with PII redaction into Comprehend sentiment analysis feeding the escalation queue.',
  },
};
