import { useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, Link } from 'lucide-react';
import Modal from './ui/Modal';
import { btn } from './ui/buttons';
import { useArchStore } from '../store/useArchStore';
import { encodeProjectToUrlHash } from '../utils/projectSerializer';

export default function ShareModal({ onClose }: { onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const projectName = useArchStore((s) => s.projectName);
  const region = useArchStore((s) => s.region);
  const nodes = useArchStore((s) => s.nodes);
  const edges = useArchStore((s) => s.edges);
  const securityGroups = useArchStore((s) => s.securityGroups);
  const viewport = useArchStore((s) => s.viewport);

  const share = useMemo(
    () => encodeProjectToUrlHash({ projectName, region, nodes, edges, securityGroups, viewport }),
    [projectName, region, nodes, edges, securityGroups, viewport]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(share.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Modal
      title="Share architecture link"
      subtitle="Anyone with the link opens this exact diagram. Nothing is uploaded."
      icon={Link}
      size="md"
      onClose={onClose}
      footer={
        <button type="button" onClick={onClose} className={btn.secondary}>
          Done
        </button>
      }
    >
    <div className="space-y-4">
      <p className="text-[11px] leading-relaxed text-ink-4">
        This link contains the entire architecture — topology, configuration, and security groups — compressed
        into the URL. No backend or account is required.
      </p>

      <div>
        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-ink-5">
          Shareable URL
        </label>
        <div className="flex gap-2">
          <input
            readOnly
            value={share.url}
            onFocus={(event) => event.currentTarget.select()}
            className="min-w-0 flex-1 rounded-md border border-line bg-surface-2/60 px-2 py-2 font-mono text-[10px] text-ink-3 outline-none focus:border-accent/60"
            aria-label="Shareable URL"
          />
          <button
            type="button"
            onClick={handleCopy}
            className={btn.primary}
          >
            {copied ? <Check size={13} className="text-success-ink" /> : <Copy size={13} />}
            {copied ? 'Copied!' : 'Copy Share Link'}
          </button>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <span className="rounded-full border border-line-strong bg-surface-2 px-2 py-0.5 font-mono text-[10px] text-ink-4">
            {share.charLength.toLocaleString()} chars • Zero-backend link
          </span>
        </div>
      </div>

      {share.isLarge && (
        <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-[11px] leading-relaxed text-warning-ink">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>
            Large diagram (&gt;8KB URL): some chat apps may truncate long links. Consider exporting
            .archcraft.json instead.
          </span>
        </div>
      )}
    </div>

    </Modal>
  );
}
