import { AlertOctagon, AlertTriangle, Info, type LucideIcon } from 'lucide-react';
import type { LintFinding, LintSeverity } from '../../utils/architectureLinter';

const SEVERITY_ICON: Record<LintSeverity, LucideIcon> = {
  critical: AlertOctagon,
  warning: AlertTriangle,
  info: Info,
};

const SEVERITY_CLASS: Record<LintSeverity, string> = {
  critical: 'border-danger/80 bg-badge-danger/90 text-badge-danger-ink',
  warning: 'border-warning/80 bg-badge-warning/90 text-badge-warning-ink',
  info: 'border-accent/80 bg-badge-info/90 text-badge-info-ink',
};

const SEVERITY_SHADOW: Record<LintSeverity, string> = {
  critical: 'var(--app-badge-danger-shadow)',
  warning: 'var(--app-badge-warning-shadow)',
  info: 'var(--app-badge-info-shadow)',
};

const SEVERITY_LABEL: Record<LintSeverity, string> = {
  critical: 'Critical',
  warning: 'Warning',
  info: 'Info',
};

export default function FindingBadge({ findings }: { findings: LintFinding[] }) {
  if (findings.length === 0) return null;

  const severity: LintSeverity = findings.some((finding) => finding.severity === 'critical')
    ? 'critical'
    : findings.some((finding) => finding.severity === 'warning')
      ? 'warning'
      : 'info';

  const Icon = SEVERITY_ICON[severity];

  return (
    <div
      title={findings.map((finding) => `[${finding.severity.toUpperCase()} ${finding.ruleId}] ${finding.title}`).join('\n')}
      className={`pointer-events-auto absolute right-2 top-2 z-30 flex h-7 min-w-7 items-center justify-center gap-1 rounded-lg border px-1.5 text-[11px] font-bold backdrop-blur-sm ${SEVERITY_CLASS[severity]}`}
      style={{ boxShadow: SEVERITY_SHADOW[severity] }}
      aria-label={`${findings.length} ${SEVERITY_LABEL[severity].toLowerCase()} finding${findings.length === 1 ? '' : 's'}`}
    >
      <Icon size={13} className="shrink-0" />
      <span className="leading-none tabular-nums">{findings.length}</span>
    </div>
  );
}
