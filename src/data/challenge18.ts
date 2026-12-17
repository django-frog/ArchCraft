import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeScenarioGraph } from './challenge01';
import { AWS_CATALOG } from './awsCatalog';

export const CHALLENGE_18_ID = 'daily-10-ai-support-document-pipeline';
export const AVATARS = 'avatars-bucket';
export const INVOICES = 'invoices-bucket';
export const CALLS = 'call-recordings-bucket';
export const ESCALATION = 'escalation-queue';

export const CHALLENGE_18_METADATA = {
  id: CHALLENGE_18_ID,
  title: 'Day 10: Automated Customer Support & Document Processing with AWS AI',
  domain: 'Design Cost-Optimized & Decoupled Architectures (AI services)',
  difficulty: 'Intermediate',
  estimatedTime: '15 mins',
  sourcePattern:
    'Build an event-driven AI pipeline without training custom models. Uploaded avatars must be moderated, scanned PDF invoices must become structured data, and support-call audio must be transcribed with PII redacted and analysed for negative sentiment so urgent complaints escalate immediately. Three S3 buckets and an escalation queue are already on the canvas.',
} as const;

export const CHALLENGE_18_SYMPTOMS = [
  { title: 'Unsafe Avatars Go Live', text: 'Users upload avatars to avatars-bucket and they are published unchecked, so inappropriate images can appear on profiles.' },
  { title: 'Invoices Are Just Pictures', text: 'Scanned PDF invoices in invoices-bucket are images of text. Finance retypes every field and table by hand.' },
  { title: 'Calls Nobody Listens To', text: 'Support call audio sits in call-recordings-bucket. It contains customer PII and angry customers wait because nobody reads or hears the recordings.' },
] as const;

export const CHALLENGE_18_GOALS = [
  'avatars-bucket → Amazon Rekognition configured for Content moderation.',
  'invoices-bucket → Amazon Textract configured for Forms & Tables (or Expense) to extract key-value pairs and tables from scanned PDFs.',
  'call-recordings-bucket → Amazon Transcribe with PII redaction on → Amazon Comprehend with Sentiment analysis → escalation-queue.',
  'Use the managed AI APIs only: no SageMaker custom model training for problems the managed services already solve.',
] as const;

export const CHALLENGE_18_HINTS = [
  { tier: 'Tier 1 · Match the service to the data', text: 'Images → Rekognition. Scanned documents/PDFs → Textract. Audio → Transcribe. Plain text analysis → Comprehend. Draw the arrows in the direction data flows: bucket → service.' },
  { tier: 'Tier 2 · Configure the feature', text: 'Rekognition defaults to Label detection: switch it to Content moderation. Textract must use Forms & Tables (AnalyzeDocument) or Expense, not plain text detection. Transcribe has a PII redaction switch: turn it on before the transcript is passed on.' },
  { tier: 'Tier 3 · Chain the call pipeline', text: 'call-recordings-bucket → Transcribe → Comprehend (Sentiment analysis) → escalation-queue. Textract extracts text and tables from scanned documents; Comprehend only understands plain text that is already digital, so it cannot read a scanned invoice. SageMaker is for training your own model and is unnecessary here.' },
] as const;

export function createChallenge18Scenario(): ChallengeScenarioGraph {
  const bucket = (id: string, y: number, notes: string): AppNode => ({
    id, type: 'serviceNode', position: { x: 60, y }, data: { label: id, serviceType: 's3', securityGroupIds: [], config: { ...AWS_CATALOG.s3.defaultConfig, storageGb: 200, publicAccessBlock: true }, notes },
  });
  const nodes: AppNode[] = [
    bucket(AVATARS, 40, 'User-uploaded profile pictures.'),
    bucket(INVOICES, 240, 'Scanned PDF invoices.'),
    bucket(CALLS, 440, 'Support call audio recordings (customer PII inside).'),
    { id: ESCALATION, type: 'serviceNode', position: { x: 900, y: 440 }, data: { label: ESCALATION, serviceType: 'sqs', securityGroupIds: [], config: { ...AWS_CATALOG.sqs.defaultConfig }, notes: 'Urgent complaints for the support team.' } },
  ];
  return { projectName: 'AI Pipeline — Moderation, Documents & Calls', region: 'us-east-1', nodes, edges: [] as AppEdge[], securityGroups: [] };
}
