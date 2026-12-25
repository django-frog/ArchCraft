import { useArchStore } from '../store/useArchStore';
import { confirmDialog } from '../store/useConfirmStore';

/** Clears the whole diagram (no starter nodes or security groups are re-seeded). */
export async function confirmAndClearCanvas(): Promise<void> {
  const state = useArchStore.getState();
  if (state.nodes.length > 0 || state.edges.length > 0 || state.securityGroups.length > 0) {
    const ok = await confirmDialog({
      title: 'Clear the canvas?',
      message: 'This removes all nodes, connections and security groups from the current diagram.',
      confirmLabel: 'Clear canvas',
      danger: true,
    });
    if (!ok) return;
  }
  useArchStore.getState().clearCanvas();
}
