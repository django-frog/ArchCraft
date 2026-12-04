import { useEffect, useMemo } from 'react';
import { ArrowRight, GraduationCap, ShieldCheck, Trophy, X } from 'lucide-react';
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

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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
    <div
      data-shortcut-scope="modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-6 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={review.title}
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-success/40 bg-surface shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line bg-success/5 px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-success/40 bg-success/10 text-success">
              <Trophy size={20} />
            </span>
            <div>
              <h2 className="text-base font-semibold text-ink">{review.title}</h2>
              <p className="mt-0.5 text-[11px] text-ink-4">{review.subtitle}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-ink-5 hover:bg-surface-3 hover:text-ink-2" aria-label="Close summary">
            <X size={16} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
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

        <div className="flex justify-end border-t border-line px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-md bg-accent-strong px-4 py-1.5 text-xs font-medium text-white hover:bg-accent-hover">
            Back to canvas
          </button>
        </div>
      </div>
    </div>
  );
}
