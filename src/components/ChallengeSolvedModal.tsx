import { useMemo } from 'react';
import { ArrowRight, GraduationCap, ShieldCheck, Trophy } from 'lucide-react';
import Modal from './ui/Modal';
import { btn } from './ui/buttons';
import type { ChallengeEntry } from '../data/challengeRegistry';
import { useArchStore } from '../store/useArchStore';
import { formatUsd, summarizeCost } from '../utils/challengeCost';

interface ChallengeSolvedModalProps {
  entry: ChallengeEntry;
  onClose: () => void;
}

export default function ChallengeSolvedModal({ entry, onClose }: ChallengeSolvedModalProps) {
  const nodes = useArchStore((s) => s.nodes);
  const edges = useArchStore((s) => s.edges);
  const region = useArchStore((s) => s.region);
  const prices = useArchStore((s) => s.prices);
  const review = entry.solvedReview;

  const analysis = useMemo(() => {
    const scenario = entry.createScenario();
    const before = summarizeCost(scenario.nodes, region, prices);
    const after = summarizeCost(nodes, region, prices);
    const types = [...new Set([...before.rows, ...after.rows].map((row) => row.serviceType))];
    const rows = types
      .map((type) => {
        const b = before.rows.find((row) => row.serviceType === type);
        const a = after.rows.find((row) => row.serviceType === type);
        return { type, name: (a ?? b)!.name, before: b?.monthly ?? 0, after: a?.monthly ?? 0 };
      })
      .sort((x, y) => y.after - x.after || y.before - x.before);
    return {
      before,
      after,
      rows,
      metrics: review?.metrics({
        before: { nodes: scenario.nodes, edges: scenario.edges },
        after: { nodes, edges },
        region,
        prices,
      }),
    };
  }, [entry, review, nodes, edges, region, prices]);

  if (!review) return null;
  const columns = review.columns ?? { before: 'Before', after: 'After' };

  return (
    <Modal
      title={review.title}
      subtitle={review.subtitle}
      icon={Trophy}
      tone="success"
      size="xl"
      onClose={onClose}
      footer={
        <button type="button" onClick={onClose} className={btn.primary}>
          Back to canvas
        </button>
      }
    >
      <div className="space-y-7">
      <section>
        <h3 className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-ink-4">
          <ShieldCheck size={13} /> 1 · Before vs. after architecture
        </h3>
        <div className="space-y-2">
          {review.comparison.map((row) => (
            <div key={row.topic} className="grid grid-cols-[7rem_1fr_auto_1fr] items-stretch gap-2 text-[11px]">
              <div className="flex items-center font-semibold text-ink-3">{row.topic}</div>
              <div className="rounded-lg border border-danger/25 bg-danger/5 p-2.5 leading-relaxed text-ink-3">{row.before}</div>
              <ArrowRight size={14} className="self-center text-ink-5" />
              <div className="rounded-lg border border-success/25 bg-success/5 p-2.5 leading-relaxed text-ink-3">{row.after}</div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3 className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-ink-4">
          <Trophy size={13} /> 2 · Live cost &amp; resilience delta
        </h3>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-line bg-surface-2/40 p-3">
            <div className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-ink-5">
              Monthly cost · {region} · current price file
            </div>
            <table className="w-full text-[11px]">
              <thead className="text-left text-[10px] text-ink-5">
                <tr>
                  <th className="pb-1 font-medium">Service</th>
                  <th className="pb-1 text-right font-medium">{columns.before}</th>
                  <th className="pb-1 text-right font-medium">{columns.after}</th>
                </tr>
              </thead>
              <tbody className="text-ink-3">
                {analysis.rows.map((row) => (
                  <tr key={row.type} className="border-t border-line/70">
                    <td className="py-1 pr-2">{row.name}</td>
                    <td className="py-1 text-right font-mono">{row.before ? formatUsd(row.before) : '—'}</td>
                    <td className="py-1 text-right font-mono">{row.after ? formatUsd(row.after) : '—'}</td>
                  </tr>
                ))}
                <tr className="border-t border-line-strong font-semibold text-ink">
                  <td className="py-1.5">Total</td>
                  <td className="py-1.5 text-right font-mono">{formatUsd(analysis.before.total)}</td>
                  <td className="py-1.5 text-right font-mono">{formatUsd(analysis.after.total)}</td>
                </tr>
              </tbody>
            </table>
            <p className="mt-2 text-[11px] leading-relaxed text-ink-4">
              {review.costNarrative(analysis.before.total, analysis.after.total)}
            </p>
            {analysis.metrics?.notes.map((note) => (
              <p key={note} className="mt-1.5 rounded border border-warning/30 bg-warning/5 p-2 text-[10px] leading-relaxed text-warning-ink">
                {note}
              </p>
            ))}
          </div>

          <div className="rounded-lg border border-line bg-surface-2/40 p-3">
            <div className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-ink-5">{review.metricsTitle}</div>
            <table className="w-full text-[11px]">
              <tbody className="text-ink-3">
                {(analysis.metrics?.rows ?? []).map(([label, before, after]) => (
                  <tr key={label} className="border-t border-line/70 first:border-t-0">
                    <td className="py-1.5 pr-2">{label}</td>
                    <td className="py-1.5 pr-2 text-right font-mono text-danger-ink">{before}</td>
                    <td className="py-1.5 text-right font-mono text-success-ink">{after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-[10px] leading-relaxed text-ink-5">
              Costs use ArchCraft&apos;s pricing engine on the graph you built; the first column is the original starting topology.
            </p>
          </div>
        </div>
      </section>

      <section>
        <h3 className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-ink-4">
          <GraduationCap size={13} /> 3 · {review.debriefHeading ?? 'SAA-C03 exam trap debrief'}
        </h3>
        <div className="space-y-2">
          {review.examTraps.map((trap) => (
            <div key={trap.heading} className="rounded-lg border border-accent/20 bg-accent/5 p-3">
              <div className="text-[11px] font-semibold text-ink">{trap.heading}</div>
              <p className="mt-1 text-[11px] leading-relaxed text-ink-3">{trap.body}</p>
            </div>
          ))}
        </div>
      </section>
      </div>
    </Modal>
  );
}
