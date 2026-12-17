import type { AppEdge, AppNode } from '../store/useArchStore';
import type { ChallengeCheck, ChallengeEvaluation } from '../data/challenges';
import { AVATARS, CALLS, ESCALATION, INVOICES } from '../data/challenge18';
import { cfg, norm } from './vpcGraph';
import { GraphModel, checkResult } from './graphModel';

/** Deterministic evaluator for Daily Challenge 10 (managed AI services in an event-driven pipeline). */

const GLUE = new Set(['lambda', 'step-functions', 'eventbridge', 'sns', 'sqs']);

/** Services reached by following outgoing edges from `from`, passing through glue services (Lambda, EventBridge, ...). */
function downstream(m: GraphModel, from: string, type: string): AppNode[] {
  const found: AppNode[] = [];
  const seen = new Set([from]);
  const queue = [from];
  while (queue.length) {
    const id = queue.shift()!;
    for (const t of m.targets(id)) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      if (t.data.serviceType === type) found.push(t);
      if (GLUE.has(t.data.serviceType) || t.data.serviceType === type) queue.push(t.id);
    }
  }
  return found;
}

export function checkAvatars(m: GraphModel): ChallengeCheck {
  const reks = downstream(m, AVATARS, 'rekognition');
  const moderated = reks.find((r) => norm(cfg(r).feature) === 'content moderation');
  return checkResult('avatar-moderation', 'avatars-bucket → Amazon Rekognition with Content moderation.', [
    [reks.length > 0, reks.length ? 'avatars-bucket feeds Amazon Rekognition.' : 'Connect avatars-bucket to Amazon Rekognition: it analyses images with no model training.'],
    [!reks.length || !!moderated, !reks.length ? 'Choose Content moderation once connected.' : moderated ? 'Rekognition runs Content moderation to flag unsafe or inappropriate images.' : `Rekognition is set to "${cfg(reks[0]).feature}". Switch the feature to Content moderation to detect unsafe content.`],
  ]);
}

export function checkInvoices(m: GraphModel): ChallengeCheck {
  const tex = downstream(m, INVOICES, 'textract');
  const good = tex.find((t) => /forms|expense/i.test(String(cfg(t).feature)));
  const comp = downstream(m, INVOICES, 'comprehend');
  return checkResult('invoice-extraction', 'invoices-bucket → Amazon Textract extracting forms and tables.', [
    [tex.length > 0, tex.length ? 'invoices-bucket feeds Amazon Textract.' : comp.length ? 'Comprehend alone cannot do this: it analyses plain text (sentiment, entities), it does not read scanned documents. Textract extracts text, key-value pairs and tables from scanned PDFs and images, so use Textract.' : 'Connect invoices-bucket to Amazon Textract to extract fields and tables from scanned PDFs.'],
    [!tex.length || !!good, !tex.length ? 'Use Forms & Tables once connected.' : good ? `Textract uses "${cfg(good).feature}" to return structured key-value pairs and tables.` : `Textract is set to "${cfg(tex[0]).feature}" which returns raw text only. Use Forms & Tables (AnalyzeDocument) or Expense for structured invoice fields.`],
  ]);
}

export function checkCallPipeline(m: GraphModel): ChallengeCheck {
  const trs = downstream(m, CALLS, 'transcribe');
  const tr = trs.find((t) => cfg(t).piiRedaction === true) ?? trs[0];
  const comps = tr ? downstream(m, tr.id, 'comprehend') : [];
  const comp = comps.find((c) => norm(cfg(c).feature) === 'sentiment analysis') ?? comps[0];
  const esc = comp ? m.get(ESCALATION) : undefined;
  const reaches = !!comp && !!esc && (m.linked(comp.id, ESCALATION) && m.targets(comp.id).some((t) => t.id === ESCALATION) || downstream(m, comp.id, 'sqs').some((q) => q.id === ESCALATION));
  return checkResult('call-pipeline', 'call-recordings-bucket → Transcribe (PII redaction) → Comprehend (sentiment) → escalation-queue.', [
    [trs.length > 0, trs.length ? 'call-recordings-bucket feeds Amazon Transcribe (speech to text).' : 'Connect call-recordings-bucket to Amazon Transcribe: audio must become text first.'],
    [!tr || cfg(tr).piiRedaction === true, !tr ? 'Enable PII redaction once Transcribe is connected.' : cfg(tr).piiRedaction === true ? 'Transcribe redacts customer PII from the transcript.' : 'PII redaction is off: names, card and phone numbers would flow downstream. Turn it on.'],
    [!!comp, comp ? 'Transcribe feeds Amazon Comprehend.' : 'Send the transcript to Amazon Comprehend: it works on text, which Transcribe now provides.'],
    [!comp || norm(cfg(comp).feature) === 'sentiment analysis', !comp ? 'Choose Sentiment analysis once connected.' : norm(cfg(comp).feature) === 'sentiment analysis' ? 'Comprehend scores sentiment so negative calls can be identified.' : `Comprehend is set to "${cfg(comp).feature}". Use Sentiment analysis to detect angry customers.`],
    [reaches, reaches ? 'Negative-sentiment results reach escalation-queue.' : 'Connect Comprehend (directly or through a Lambda) to escalation-queue so urgent complaints are escalated.'],
  ]);
}

export function checkNoCustomModels(m: GraphModel): ChallengeCheck {
  const sms = m.ofType('sagemaker');
  return checkResult('managed-apis-only', 'Managed AI APIs only: no SageMaker custom model training.', [
    [sms.length === 0, sms.length ? 'SageMaker is on the canvas. It is for building, training and hosting your own models, which means data scientists, labelled data and training cost. Rekognition, Textract, Transcribe and Comprehend already solve all three requirements as managed APIs: remove SageMaker.' : 'No custom model training: pre-trained managed APIs cover every requirement.'],
  ]);
}

export function evaluateChallenge18(nodes: AppNode[], edges: AppEdge[]): ChallengeEvaluation {
  const m = new GraphModel(nodes, edges);
  const checks = [checkAvatars(m), checkInvoices(m), checkCallPipeline(m), checkNoCustomModels(m)];
  const n = checks.filter((c) => c.passed).length;
  return { passed: n === checks.length, score: Math.round((n / checks.length) * 100), checks };
}

export function summarizeAi(nodes: AppNode[], edges: AppEdge[]) {
  const m = new GraphModel(nodes, edges);
  const first = (from: string, t: string) => downstream(m, from, t)[0];
  return {
    avatars: first(AVATARS, 'rekognition') ? `Rekognition · ${cfg(first(AVATARS, 'rekognition')).feature}` : 'Unchecked',
    invoices: first(INVOICES, 'textract') ? `Textract · ${cfg(first(INVOICES, 'textract')).feature}` : 'Manual retyping',
    calls: first(CALLS, 'transcribe') ? `Transcribe${cfg(first(CALLS, 'transcribe')).piiRedaction ? ' (PII redacted)' : ''} → ${downstream(m, first(CALLS, 'transcribe').id, 'comprehend').length ? 'Comprehend' : 'no analysis'}` : 'Unprocessed audio',
    models: m.ofType('sagemaker').length ? 'SageMaker custom model' : 'Managed APIs only',
  };
}
