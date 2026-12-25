import { ArrowRight, Boxes, Gauge, Trophy, Waypoints, X, type LucideIcon } from 'lucide-react';

interface OnboardingViewProps {
  onOpenChallenges: () => void;
  onStartBlank: () => void;
  onDismiss: () => void;
}

const STEPS: Array<{ icon: LucideIcon; title: string; body: string }> = [
  {
    icon: Boxes,
    title: 'Build your topology',
    body: 'Place AWS services on the canvas, nest subnets inside VPCs, and connect them to model real traffic paths.',
  },
  {
    icon: Gauge,
    title: 'Inspect trade-offs and gaps',
    body: 'Live cost estimates and the Well-Architected Advisor surface security, reliability, networking and FinOps issues as you design.',
  },
  {
    icon: Trophy,
    title: 'Solve SAA / CLF-C02 challenges',
    body: 'Work through exam-style case studies and daily labs with live grading, progressive hints and debriefs.',
  },
];

export default function OnboardingView({ onOpenChallenges, onStartBlank, onDismiss }: OnboardingViewProps) {
  return (
    <div className="relative flex h-full w-full flex-col overflow-y-auto bg-canvas text-ink">
      <header className="flex shrink-0 items-center justify-between border-b border-line px-5 py-3">
        <div className="flex items-center gap-2 text-accent">
          <Waypoints size={20} />
          <span className="text-sm font-bold tracking-tight text-ink">
            AWS <span className="text-accent">ArchCraft</span>
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="flex items-center gap-1.5 rounded-md border border-line-strong bg-surface-2 px-2.5 py-1.5 text-[11px] text-ink-3 transition-colors hover:border-accent/60 hover:text-ink"
          aria-label="Close guide"
        >
          <X size={13} /> Back to canvas
        </button>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-6 py-10">
        <div className="rounded-2xl border border-line bg-surface/80 p-6 shadow-xl shadow-shadow sm:p-9">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.15em] text-accent">
            Welcome
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Design AWS architectures that hold up in the real world
          </h1>
          <p className="mt-2 max-w-2xl text-xs leading-relaxed text-ink-4 sm:text-sm">
            ArchCraft is a browser-based AWS design studio with live pricing, Well-Architected linting and
            hands-on certification challenges. No account or backend required.
          </p>

          <ol className="mt-7 grid gap-3 sm:grid-cols-3">
            {STEPS.map((step, index) => {
              const Icon = step.icon;
              return (
                <li
                  key={step.title}
                  className="rounded-xl border border-line bg-surface-2/60 p-4"
                >
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-accent/40 bg-accent/10 text-accent">
                      <Icon size={15} />
                    </span>
                    <span className="font-mono text-[10px] font-semibold text-ink-5">
                      STEP {index + 1}
                    </span>
                  </div>
                  <h2 className="mt-3 text-xs font-semibold text-ink">{step.title}</h2>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-ink-4">{step.body}</p>
                </li>
              );
            })}
          </ol>

          <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-line pt-6">
            <button
              type="button"
              onClick={onOpenChallenges}
              className="inline-flex items-center gap-2 rounded-lg bg-accent-strong px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
            >
              <Trophy size={15} /> Open Challenges <ArrowRight size={14} />
            </button>
            <button
              type="button"
              onClick={onStartBlank}
              className="inline-flex items-center gap-2 rounded-lg border border-line-strong bg-surface-2 px-5 py-2.5 text-xs font-medium text-ink-2 transition-colors hover:border-accent/60 hover:bg-surface-3"
            >
              Start on a blank canvas
            </button>
            <span className="text-[10px] text-ink-5 sm:ml-auto">
              You can reopen this guide anytime from the toolbar.
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
