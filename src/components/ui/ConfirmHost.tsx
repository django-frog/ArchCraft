import { AlertTriangle, HelpCircle } from 'lucide-react';
import { useConfirmStore } from '../../store/useConfirmStore';
import Modal from './Modal';
import { btn } from './buttons';

/** Renders the app-wide confirmation dialog. Mount once. */
export default function ConfirmHost() {
  const request = useConfirmStore((s) => s.request);
  const settle = useConfirmStore((s) => s.settle);
  if (!request) return null;

  return (
    <Modal
      size="sm"
      tone={request.danger ? 'danger' : 'accent'}
      icon={request.danger ? AlertTriangle : HelpCircle}
      title={request.title}
      onClose={() => settle(false)}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={() => settle(false)}>
            {request.cancelLabel ?? 'Cancel'}
          </button>
          <button type="button" data-autofocus className={request.danger ? btn.danger : btn.primary} onClick={() => settle(true)}>
            {request.confirmLabel ?? 'Confirm'}
          </button>
        </>
      }
    >
      <p className="text-[13px] leading-relaxed text-ink-3">{request.message}</p>
    </Modal>
  );
}
