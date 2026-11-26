import { useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  CircleCheck,
  CircleDollarSign,
  FileText,
  Moon,
  Scan,
  Share2,
  ShieldCheck,
  Sun,
  Upload,
  Waypoints,
} from 'lucide-react';
import { AWS_REGIONS } from '../data/awsCatalog';
import { formatSyncedAt } from '../data/pricingData';
import { useArchitectureLint } from '../hooks/useArchitectureLint';
import { useArchStore } from '../store/useArchStore';
import { useUiStore } from '../store/useUiStore';
import ImportModal from './ImportModal';
import PanelModeControl from './PanelModeControl';
import ShareModal from './ShareModal';

interface TopToolbarProps {
  onOpenSecurityGroups: () => void;
  onOpenExport: () => void;
  onOpenAdvisor: () => void;
  onToggleFocus: () => void;
}

interface ToolbarActionsProps extends TopToolbarProps {
  onOpenImport: () => void;
  onOpenShare: () => void;
}

function ToolbarActions({
  onOpenSecurityGroups,
  onOpenExport,
  onOpenAdvisor,
  onToggleFocus,
  onOpenImport,
  onOpenShare,
}: ToolbarActionsProps) {
  const prices = useArchStore((s) => s.prices);
  const monthlyCost = useArchStore((s) => s.getTotalMonthlyCost());
  const { counts, score } = useArchitectureLint();

  const healthStyle =
    counts.critical > 0
      ? 'border-danger/40 bg-danger/5 text-danger'
      : counts.warning > 0
        ? 'border-warning/40 bg-warning/5 text-warning'
        : 'border-success/40 bg-success/5 text-success';
  const HealthIcon = counts.critical > 0 ? AlertOctagon : counts.warning > 0 ? AlertTriangle : CircleCheck;
  const healthLabel =
    counts.critical + counts.warning + counts.info === 0
      ? 'Healthy'
      : `${counts.critical} Critical • ${counts.warning} Warnings${counts.info > 0 ? ` • ${counts.info} Info` : ''}`;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={onOpenAdvisor}
        className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-left transition-colors hover:shadow-md ${healthStyle}`}
        title="Open Well-Architected Advisor"
      >
        <HealthIcon size={15} />
        <span className="leading-tight">
          <span className="block font-mono text-xs font-semibold">Score: {score}/100</span>
          <span className="block text-[9px] opacity-80">{healthLabel}</span>
        </span>
      </button>

      <div
        className="flex items-center gap-2 rounded-lg border border-success/20 bg-success/5 px-3 py-1.5"
        title={prices ? `${prices.source} · ${prices.syncedAt}` : 'Built-in us-east-1 defaults'}
      >
        <CircleDollarSign size={15} className="text-success" />
        <div className="leading-tight">
          <div className="flex items-center gap-1 text-[9px] uppercase tracking-wide text-success/80">
            <Activity size={9} /> Estimated spend
          </div>
          <div className="flex items-baseline gap-2 font-mono text-xs font-semibold text-success-ink">
            ${monthlyCost.toFixed(2)}<span className="text-[9px] font-normal text-success/70">/mo</span>
            <span className="text-[10px] font-normal text-ink-4">${(monthlyCost * 12).toFixed(2)}/yr</span>
          </div>
          <div className="mt-0.5 text-[9px] text-ink-5">
            AWS Rates • Synced {formatSyncedAt(prices?.syncedAt)}
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={onToggleFocus}
        className="flex items-center gap-1.5 rounded-md border border-violet/40 bg-violet/10 px-3 py-2 text-xs text-violet-ink hover:border-violet/70 hover:bg-violet/20"
        title="Focus Mode: hide all panels for a clean screenshot (Esc to exit)"
      >
        <Scan size={14} /> Focus Mode
      </button>

      <button
        type="button"
        onClick={onOpenSecurityGroups}
        className="flex items-center gap-1.5 rounded-md border border-line-strong bg-surface-2 px-3 py-2 text-xs text-ink-2 hover:border-accent/60 hover:bg-surface-3"
      >
        <ShieldCheck size={14} /> Security Groups
      </button>

      <button
        type="button"
        onClick={onOpenImport}
        className="flex items-center gap-1.5 rounded-md border border-line-strong bg-surface-2 px-3 py-2 text-xs text-ink-2 hover:border-accent/60 hover:bg-surface-3"
        title="Import a .archcraft.json project"
      >
        <Upload size={14} /> Import
      </button>

      <button
        type="button"
        onClick={onOpenShare}
        className="flex items-center gap-1.5 rounded-md border border-line-strong bg-surface-2 px-3 py-2 text-xs text-ink-2 hover:border-accent/60 hover:bg-surface-3"
        title="Copy a zero-backend share link for this architecture"
      >
        <Share2 size={14} /> Share
      </button>

      <button
        type="button"
        onClick={onOpenExport}
        className="flex items-center gap-1.5 rounded-md bg-accent-strong px-3 py-2 text-xs font-medium text-white hover:bg-accent-hover"
        title="Quick save as .archcraft.json"
      >
        <FileText size={14} /> Export Spec
      </button>
    </div>
  );
}

export default function TopToolbar(props: TopToolbarProps) {
  const projectName = useArchStore((s) => s.projectName);
  const setProjectName = useArchStore((s) => s.setProjectName);
  const region = useArchStore((s) => s.region);
  const setRegion = useArchStore((s) => s.setRegion);
  const actionsMode = useUiStore((s) => s.panelModes.actions);
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const [importOpen, setImportOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [actionsHovered, setActionsHovered] = useState(false);

  // Pinned keeps the actions inline; auto reveals them on hover or keyboard focus
  // of the handle. Hidden is intentionally not offered for the actions bar.
  const actionsVisible = actionsMode === 'pinned' || (actionsMode === 'auto' && actionsHovered);
  const actionProps: ToolbarActionsProps = {
    ...props,
    onOpenImport: () => setImportOpen(true),
    onOpenShare: () => setShareOpen(true),
  };

  // Always visible in the header's top-right corner, independent of the
  // actions panel mode (pinned / auto).
  const themeToggle = (
    <button
      type="button"
      onClick={toggleTheme}
      className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line-strong bg-surface-2 text-ink-3 transition-colors hover:border-accent/60 hover:bg-surface-3 hover:text-accent"
      title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
      aria-pressed={theme === 'light'}
    >
      {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
    </button>
  );

  return (
    <>
      <header className="relative z-10 flex shrink-0 flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-2.5">
        <div className="flex items-center gap-2 text-accent">
          <Waypoints size={20} />
          <span className="text-sm font-bold tracking-tight text-ink">
            AWS <span className="text-accent">ArchCraft</span>
          </span>
        </div>

        <div className="h-6 w-px bg-surface-3" />

        <input
          value={projectName}
          onChange={(event) => setProjectName(event.target.value)}
          className="w-64 rounded-md border border-transparent bg-transparent px-2 py-1 text-xs font-medium text-ink-2 outline-none hover:border-line-strong focus:border-accent focus:bg-surface-2"
          aria-label="Project name"
        />

        <label className="flex items-center gap-2 text-[10px] uppercase tracking-wide text-ink-5">
          Region
          <select
            value={region}
            onChange={(event) => setRegion(event.target.value)}
            className="rounded-md border border-line-strong bg-surface-2 px-2 py-1 text-xs normal-case text-ink-2 outline-none focus:border-accent"
          >
            {Object.entries(AWS_REGIONS).map(([key, info]) => (
              <option key={key} value={key}>
                {info.name} ({key})
              </option>
            ))}
          </select>
        </label>

        <div className="ml-auto flex items-center gap-2">
          {actionsMode === 'pinned' ? (
            <>
              <ToolbarActions {...actionProps} />
              <PanelModeControl panel="actions" label="Actions" variant="inline" />
            </>
          ) : (
            <div
              className="flex items-center gap-2 py-2 pl-4 -my-2"
              onMouseEnter={() => setActionsHovered(true)}
              onMouseLeave={() => setActionsHovered(false)}
              onFocus={() => setActionsHovered(true)}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setActionsHovered(false);
              }}
            >
              <PanelModeControl panel="actions" label="Actions" variant="inline" />
              {actionsVisible && (
                <div className="absolute right-14 top-full z-30 rounded-xl border border-line-strong bg-surface-2/95 px-2 pb-2 pt-3 shadow-2xl backdrop-blur">
                  <ToolbarActions {...actionProps} />
                </div>
              )}
            </div>
          )}
          {themeToggle}
        </div>
      </header>

      {importOpen && <ImportModal onClose={() => setImportOpen(false)} />}
      {shareOpen && <ShareModal onClose={() => setShareOpen(false)} />}
    </>
  );
}
