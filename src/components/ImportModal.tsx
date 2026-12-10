import { useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { AlertOctagon, Braces, Upload } from 'lucide-react';
import Modal from './ui/Modal';
import { btn } from './ui/buttons';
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
    <Modal
      title="Import ArchCraft project"
      subtitle="Load a .archcraft.json file. This replaces the current canvas."
      icon={Upload}
      badge=".archcraft.json"
      size="lg"
      onClose={onClose}
      footer={
        <>
          <p className="mr-auto text-[11px] text-ink-5">Export first if you want to keep a backup.</p>
          <button type="button" onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button type="button" onClick={handleImport} disabled={!rawText.trim()} className={btn.primary}>
            <Upload size={13} /> Import project
          </button>
        </>
      }
    >
    <div className="space-y-4">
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
          className={btn.secondary}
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

    </Modal>
  );
}
