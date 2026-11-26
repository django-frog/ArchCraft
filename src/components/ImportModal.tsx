import { useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { AlertOctagon, Braces, Upload, X } from 'lucide-react';
import { useArchStore } from '../store/useArchStore';
import { parseAndValidateProject } from '../utils/projectSerializer';

export default function ImportModal({ onClose }: { onClose: () => void }) {
  const importProject = useArchStore((s) => s.importProject);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const readFile = async (file?: File) => {
    if (!file) return;
    try {
      const text = await file.text();
      setRawText(text);
      setFileName(file.name);
      setError(null);
    } catch {
      setError('Could not read the selected file. Please try again.');
    }
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    void readFile(event.target.files?.[0]);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    void readFile(event.dataTransfer.files[0]);
  };

  const handleImport = () => {
    const result = parseAndValidateProject(rawText);
    if (!result.valid || !result.project) {
      setError(result.error || 'Unknown validation error.');
      return;
    }

    // importProject restores the saved viewport (or fits legacy files without one).
    importProject(result.project);
    onClose();
  };

  return (
    <div
      data-shortcut-scope="modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-6 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-line-strong bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <div className="flex items-center gap-2">
            <Upload size={16} className="text-accent" />
            <h2 className="text-sm font-semibold text-ink">Import ArchCraft Project</h2>
            <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[9px] text-ink-4">
              .archcraft.json
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-ink-5 hover:bg-surface-3 hover:text-ink-2"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-7 text-center transition-colors ${
              isDragging
                ? 'border-accent bg-accent/10'
                : 'border-line-strong bg-surface-2/40 hover:border-line-strong'
            }`}
          >
            <Braces size={22} className="text-ink-5" />
            <p className="text-xs text-ink-3">
              {fileName ? (
                <span className="font-mono text-accent-hover">{fileName}</span>
              ) : (
                'Drop a .archcraft.json file here'
              )}
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded-md border border-line-strong bg-surface-2 px-3 py-1.5 text-xs text-ink-2 hover:border-accent/60 hover:bg-surface-3"
            >
              Browse files
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.archcraft.json,application/json"
              onChange={handleInputChange}
              className="hidden"
            />
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-ink-5">
              Or paste raw JSON
            </label>
            <textarea
              value={rawText}
              onChange={(event) => {
                setRawText(event.target.value);
                setFileName(null);
                setError(null);
              }}
              spellCheck={false}
              placeholder='{ "$schema": "aws-archcraft-project", ... }'
              className="h-52 w-full resize-none rounded-lg border border-line bg-surface-2/60 p-3 font-mono text-[11px] leading-relaxed text-ink-3 outline-none placeholder:text-ink-6 focus:border-accent/60"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[11px] text-danger-ink">
              <AlertOctagon size={14} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
          <p className="text-[10px] text-ink-5">Import replaces the current canvas. Export first to keep a backup.</p>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-line-strong px-3 py-1.5 text-xs text-ink-3 hover:bg-surface-3"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleImport}
              disabled={!rawText.trim()}
              className="flex items-center gap-1.5 rounded-md bg-accent-strong px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-line-strong disabled:text-ink-5"
            >
              <Upload size={13} /> Import Project
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
