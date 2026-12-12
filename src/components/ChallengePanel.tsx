import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronRight,
  Flag,
  FlaskConical,
  Lock,
  RotateCcw,
  Send,
  Target,
  Trophy,
  Unlock,
  X,
  XCircle,
} from 'lucide-react';
import { CHALLENGES, CHALLENGE_TRACKS, getChallenge, type ChallengeEntry, type ChallengeTrack } from '../data/challengeRegistry';
import { useArchStore } from '../store/useArchStore';
import { confirmDialog } from '../store/useConfirmStore';
import ChallengeSolvedModal from './ChallengeSolvedModal';

type Tab = 'scenario' | 'checklist' | 'hints';

const TABS: { key: Tab; label: string }[] = [
  { key: 'scenario', label: 'Scenario & Symptoms' },
  { key: 'checklist', label: 'Live Architecture Checklist' },
  { key: 'hints', label: 'Progressive Hints' },
];

interface ChallengePanelProps {
  challengeId: string | null;
  onSelect: (challengeId: string) => void;
  onClose: () => void;
}

function ChallengePicker({ onSelect, onClose }: Pick<ChallengePanelProps, 'onSelect' | 'onClose'>) {
  const [track, setTrack] = useState<ChallengeTrack>('daily');
  const active = CHALLENGE_TRACKS.find((t) => t.key === track) ?? CHALLENGE_TRACKS[0];
  const items = CHALLENGES.filter((c) => c.track === track);
  return (
    <>
      <PanelHeader title="Challenge Lab" onClose={onClose} />
      <div className="flex gap-1 border-b border-line px-3 pt-2" role="tablist" aria-label="Challenge collections">
        {CHALLENGE_TRACKS.map((t) => {
          const count = CHALLENGES.filter((c) => c.track === t.key).length;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={track === t.key}
              onClick={() => setTrack(t.key)}
              className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-[11px] font-medium transition-colors ${
                track === t.key ? 'border-accent text-accent' : 'border-transparent text-ink-5 hover:text-ink-2'
              }`}
            >
              {t.label}
              <span className="rounded-full bg-surface-3 px-1.5 text-[9px] text-ink-4">{count}</span>
            </button>
          );
        })}
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" role="tabpanel">
        <p className="text-[11px] leading-relaxed text-ink-4">
          {active.blurb} Each one loads a broken architecture onto the canvas; fix it with the normal editor and the
          checklist grades it live. Starting one replaces the current canvas.
        </p>
        {items.map((challenge, index) => (
          <button
            key={challenge.id}
            type="button"
            onClick={() => onSelect(challenge.id)}
            className="block w-full rounded-lg border border-line bg-surface-2/40 p-3 text-left transition-colors hover:border-accent/60 hover:bg-surface-2"
          >
            <div className="flex items-start gap-2">
              <span className="mt-0.5 shrink-0 rounded bg-surface-3 px-1.5 py-0.5 font-mono text-[9px] text-ink-4">
                {String(index + 1).padStart(2, '0')}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-ink">{challenge.title}</div>
                <div className="mt-1 text-[10px] text-ink-5">
                  {challenge.difficulty} · {challenge.estimatedTime}
                </div>
                <div className="mt-1 text-[10px] leading-relaxed text-ink-5">{challenge.domain}</div>
              </div>
            </div>
          </button>
        ))}
      </div>
    </>
  );
}

function PanelHeader({ title, subtitle, meta, onClose }: { title: string; subtitle?: string; meta?: string; onClose: () => void }) {
  return (
    <div className="flex items-start justify-between border-b border-line px-4 py-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <FlaskConical size={15} className="text-accent" />
          <h2 className="text-xs font-semibold text-ink">{title}</h2>
          {meta && (
            <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-warning-ink">
              {meta}
            </span>
          )}
        </div>
        {subtitle && <p className="mt-1 text-[11px] font-medium leading-snug text-ink-2">{subtitle}</p>}
      </div>
      <button type="button" onClick={onClose} className="rounded p-1 text-ink-5 hover:bg-surface-3 hover:text-ink-2" aria-label="Close challenge panel">
        <X size={15} />
      </button>
    </div>
  );
}

function ActiveChallenge({ entry, onSelect, onClose }: { entry: ChallengeEntry } & Pick<ChallengePanelProps, 'onSelect' | 'onClose'>) {
  const [tab, setTab] = useState<Tab>('scenario');
  const [unlockedHints, setUnlockedHints] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);

  const nodes = useArchStore((s) => s.nodes);
  const edges = useArchStore((s) => s.edges);
  const securityGroups = useArchStore((s) => s.securityGroups);
  const loadScenario = useArchStore((s) => s.loadScenario);
  const region = useArchStore((s) => s.region);
  const prices = useArchStore((s) => s.prices);
  const meter = useMemo(
    () => entry.meter?.({ nodes, edges, securityGroups, region, prices }) ?? [],
    [entry, nodes, edges, securityGroups, region, prices]
  );

  const evaluation = useMemo(
    () => entry.evaluate({ nodes, edges, securityGroups, region, prices }),
    [entry, nodes, edges, securityGroups, region, prices]
  );
  const passedCount = evaluation.checks.filter((check) => check.passed).length;

  const resetChallenge = async () => {
    const ok = await confirmDialog({
      title: 'Reset the challenge?',
      message: 'Your current canvas will be replaced with the original broken architecture. This cannot be undone.',
      confirmLabel: 'Reset challenge',
      danger: true,
    });
    if (!ok) return;
    loadScenario(entry.createScenario());
    setSubmitted(false);
    setReviewOpen(false);
    setTab('scenario');
  };

  const submitAndGrade = () => {
    setSubmitted(true);
    setTab('checklist');
    if (evaluation.passed && entry.solvedReview) setReviewOpen(true);
  };

  return (
    <>
      <PanelHeader title="Challenge Lab" subtitle={entry.title} meta={entry.difficulty} onClose={onClose} />
      <p className="border-b border-line px-4 py-1.5 text-[10px] text-ink-5">
        {entry.domain} · {entry.estimatedTime}
      </p>

      <div className="border-b border-line px-4 py-3">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-full border-2 bg-surface-2 ${
              evaluation.passed ? 'border-success text-success' : 'border-warning text-warning'
            }`}
            aria-label={`Score ${evaluation.score} percent`}
          >
            <span className="font-mono text-base font-bold leading-none">{evaluation.score}</span>
            <span className="text-[7px] uppercase tracking-wide opacity-70">score</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold text-ink-3">
              Live checks: {passedCount}/{evaluation.checks.length} passing
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
              <div
                className={`h-full rounded-full transition-all ${evaluation.passed ? 'bg-success' : 'bg-warning'}`}
                style={{ width: `${evaluation.score}%` }}
              />
            </div>
            <div className="mt-1 text-[9px] text-ink-5">Updates as you edit nodes, subnets, routes and security groups.</div>
          </div>
        </div>
        {meter.length > 0 && (
          <div className="mt-3 grid grid-cols-2 gap-2" aria-label="Live meters">
            {meter.map((item) => (
              <div
                key={item.label}
                className={`rounded-md border px-2.5 py-1.5 ${
                  item.tone === 'ok' ? 'border-success/40 bg-success/5' : item.tone === 'warn' ? 'border-warning/40 bg-warning/5' : 'border-danger/40 bg-danger/5'
                }`}
              >
                <div className="text-[9px] uppercase tracking-wide text-ink-5">{item.label}</div>
                <div className={`font-mono text-sm font-semibold ${item.tone === 'ok' ? 'text-success' : item.tone === 'warn' ? 'text-warning-ink' : 'text-danger-ink'}`}>{item.value}</div>
                {item.detail && <div className="text-[9px] leading-snug text-ink-4">{item.detail}</div>}
              </div>
            ))}
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={resetChallenge} className="flex items-center gap-1.5 rounded-md border border-line-strong bg-surface-2 px-3 py-1.5 text-[11px] text-ink-3 hover:border-warning/60 hover:text-warning-ink">
            <RotateCcw size={12} /> Reset Challenge
          </button>
          <button type="button" onClick={submitAndGrade} className="flex items-center gap-1.5 rounded-md bg-accent-strong px-3 py-1.5 text-[11px] font-medium text-white hover:bg-accent-hover">
            <Send size={12} /> Submit &amp; Grade Architecture
          </button>
          <button type="button" onClick={() => onSelect('')} className="ml-auto rounded-md px-2 py-1.5 text-[10px] text-ink-5 hover:text-ink-2">
            All challenges
          </button>
        </div>
      </div>

      <div className="flex border-b border-line px-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`border-b-2 px-2.5 py-2 text-[10px] font-medium transition-colors ${
              tab === t.key ? 'border-accent text-accent' : 'border-transparent text-ink-5 hover:text-ink-2'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {tab === 'scenario' && (
          <div className="space-y-4">
            {entry.briefing ? (
              <section className="overflow-hidden rounded-xl border border-line bg-surface-2/40" aria-label="Mission briefing">
                <div className="border-b border-line bg-gradient-to-br from-accent/15 via-accent/5 to-transparent px-4 py-3">
                  <div className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-accent">
                    <Target size={11} /> Mission briefing
                  </div>
                  <h3 className="mt-1 text-[13px] font-semibold leading-snug text-ink">{entry.briefing.headline}</h3>
                </div>
                <div className="space-y-3 p-4">
                  <div className="flex gap-3">
                    <Building2 size={15} className="mt-0.5 shrink-0 text-ink-4" />
                    <div>
                      <div className="text-[9px] font-semibold uppercase tracking-wide text-ink-5">The situation</div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-ink-3">{entry.briefing.situation}</p>
                    </div>
                  </div>
                  <div className="flex gap-3 rounded-lg border border-danger/20 bg-danger/5 p-2.5">
                    <AlertTriangle size={15} className="mt-0.5 shrink-0 text-danger" />
                    <div>
                      <div className="text-[9px] font-semibold uppercase tracking-wide text-danger-ink">The problem</div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-ink-3">{entry.briefing.problem}</p>
                    </div>
                  </div>
                  <div className="flex gap-3 rounded-lg border border-accent/25 bg-accent/5 p-2.5">
                    <Flag size={15} className="mt-0.5 shrink-0 text-accent" />
                    <div>
                      <div className="text-[9px] font-semibold uppercase tracking-wide text-accent">Your mission</div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-ink-2">{entry.briefing.mission}</p>
                    </div>
                  </div>
                </div>
              </section>
            ) : (
              <div className="rounded-lg border border-line bg-surface-2/40 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-5">Scenario</div>
                <p className="mt-1 text-[11px] leading-relaxed text-ink-3">{entry.sourcePattern}</p>
              </div>
            )}

            <details className="group rounded-lg border border-line bg-surface-2/30">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-ink-5 hover:text-ink-3">
                <ChevronRight size={11} className="transition-transform group-open:rotate-90" /> Full scenario details
              </summary>
              <p className="border-t border-line px-3 py-2.5 text-[11px] leading-relaxed text-ink-3">{entry.sourcePattern}</p>
            </details>

            <div>
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-ink-5">
                What is broken ({entry.symptoms.length} symptoms)
              </div>
              <div className="space-y-2">
                {entry.symptoms.map((symptom, index) => (
                  <div key={symptom.title} className="flex gap-2 rounded-lg border border-danger/20 bg-danger/5 p-2.5">
                    <AlertTriangle size={13} className="mt-0.5 shrink-0 text-danger" />
                    <p className="text-[11px] leading-relaxed text-ink-3">
                      <span className="font-semibold text-danger-ink">
                        {index + 1}. {symptom.title}:
                      </span>{' '}
                      {symptom.text}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-ink-5">What a fixed design needs</div>
              <div className="space-y-2">
                {entry.goals.map((goal) => (
                  <div key={goal} className="flex gap-2 rounded-lg border border-accent/20 bg-accent/5 p-2.5">
                    <ChevronRight size={13} className="mt-0.5 shrink-0 text-accent" />
                    <p className="text-[11px] leading-relaxed text-ink-3">{goal}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'checklist' && (
          <div className="space-y-3">
            {evaluation.passed ? (
              <div className="rounded-lg border border-success/30 bg-success/5 p-3">
                <div className="flex items-center gap-2 text-success-ink">
                  <Trophy size={15} className="text-success" />
                  <span className="text-xs font-semibold">All checks passing (100%)</span>
                </div>
                {entry.solvedReview && (
                  <button type="button" onClick={() => setReviewOpen(true)} className="mt-2 rounded-md bg-success px-3 py-1.5 text-[11px] font-medium text-white hover:opacity-90">
                    View Well-Architected review
                  </button>
                )}
                {entry.debrief && (
                  <div className="mt-3 space-y-2 text-[11px] leading-relaxed text-ink-3">
                    {entry.debrief.map((block, index) => (
                      <p key={block.heading}>
                        <span className="font-semibold text-success-ink">
                          {index + 1}. {block.heading}:
                        </span>{' '}
                        {block.body}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              submitted && (
                <div className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-[11px] text-warning-ink">
                  <span className="font-semibold">Not passing yet.</span> {passedCount}/{evaluation.checks.length} checks passed. Fix the red items below.
                </div>
              )
            )}

            <div className="space-y-2">
              {evaluation.checks.map((check) => (
                <div
                  key={check.id}
                  className={`rounded-lg border p-3 ${check.passed ? 'border-success/25 bg-success/5' : 'border-danger/25 bg-danger/5'}`}
                >
                  <div className="flex items-start gap-2">
                    {check.passed ? (
                      <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-success" />
                    ) : (
                      <XCircle size={14} className="mt-0.5 shrink-0 text-danger" />
                    )}
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-ink">{check.label}</div>
                      <p className="mt-1 text-[10px] leading-relaxed text-ink-4">{check.detail}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'hints' && (
          <div className="space-y-3">
            <p className="text-[11px] leading-relaxed text-ink-4">
              Hints are locked so you are not spoiled. Unlock them in order, only when you are stuck; each tier is more specific than the last.
            </p>
            {entry.hints.map((hint, index) => {
              const unlocked = index < unlockedHints;
              const next = index === unlockedHints;
              return (
                <div
                  key={hint.tier}
                  className={`rounded-lg border p-3 ${unlocked ? 'border-accent/20 bg-accent/5' : 'border-line bg-surface-2/40'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                      {unlocked ? <Unlock size={11} /> : <Lock size={11} className="text-ink-5" />}
                      <span className={unlocked ? '' : 'text-ink-5'}>{hint.tier}</span>
                    </div>
                    {next && (
                      <button
                        type="button"
                        onClick={() => setUnlockedHints(index + 1)}
                        className="rounded-md border border-line-strong bg-surface-2 px-2.5 py-1 text-[10px] text-ink-3 hover:border-accent/60 hover:text-accent"
                      >
                        Unlock hint
                      </button>
                    )}
                  </div>
                  {unlocked ? (
                    <p className="mt-1.5 text-[11px] leading-relaxed text-ink-3">{hint.text}</p>
                  ) : (
                    <p className="mt-1.5 text-[10px] text-ink-5">
                      {next ? 'Locked. Unlocking reveals this tier.' : `Locked. Unlock Tier ${index} first.`}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {reviewOpen && entry.solvedReview && evaluation.passed && (
        <ChallengeSolvedModal entry={entry} onClose={() => setReviewOpen(false)} />
      )}
    </>
  );
}

/**
 * A docked, non-modal panel that sits beside the canvas in the normal layout,
 * so nodes stay draggable and the inspector stays usable while it is open.
 */
export default function ChallengePanel({ challengeId, onSelect, onClose }: ChallengePanelProps) {
  const entry = getChallenge(challengeId);
  return (
    <aside
      aria-label="Design challenge"
      className="flex min-h-0 w-[24rem] max-w-[30vw] shrink-0 flex-col border-l border-line bg-surface shadow-xl"
    >
      {entry ? (
        <ActiveChallenge key={entry.id} entry={entry} onSelect={onSelect} onClose={onClose} />
      ) : (
        <ChallengePicker onSelect={onSelect} onClose={onClose} />
      )}
    </aside>
  );
}
