/** Approving or rejecting file changes and actions from the cards, the mini window and by voice. */
import type { DesktopActionProposal, DesktopFileOperationProposal } from '../../../../desktop/contracts.ts';
import type { AppCore } from '../../app/types.ts';

export function useApprovals(app: AppCore) {
  const {
    fileOperationProposals, actionProposals, fileOperationConfirmations, fileOperationActionPending,
    actionPendingId,
  } = app.state;
  const {
    setFileOperationProposals, setActionProposals, setFileOperationConfirmations,
    setFileOperationActionPending, setActionPendingId, setRequestError,
  } = app.set;
  const { pendingFileProposals, pendingActionProposals } = app.refs;

  // Keep refs in sync for listeners registered once at mount.
  pendingFileProposals.current = fileOperationProposals;
  pendingActionProposals.current = actionProposals;

  async function approveFileOperation(proposal: DesktopFileOperationProposal): Promise<void> {
    if (
      fileOperationActionPending ||
      (proposal.operation === 'delete' && fileOperationConfirmations[proposal.id] !== 'DELETE')
    ) return;
    setFileOperationActionPending(proposal.id);
    setRequestError(undefined);
    try {
      await window.vyomara.approveFileOperation(
        proposal.id,
        proposal.operation === 'delete' ? fileOperationConfirmations[proposal.id] : undefined,
      );
      setFileOperationProposals(current => current.filter(item => item.id !== proposal.id));
      setFileOperationConfirmations(current => {
        const next = { ...current };
        delete next[proposal.id];
        return next;
      });
    } catch (error) {
      setFileOperationProposals(current => current.filter(item => item.id !== proposal.id));
      setRequestError(error instanceof Error ? error.message : 'The reviewed file operation failed safely.');
    } finally {
      setFileOperationActionPending(undefined);
    }
  }

  /** Approve this change and the rest of the task's edits (deletions still ask). */
  async function approveAllFileOperations(proposal: DesktopFileOperationProposal): Promise<void> {
    if (fileOperationActionPending || proposal.operation === 'delete') return;
    setFileOperationActionPending(proposal.id);
    setRequestError(undefined);
    try {
      await window.vyomara.approveAllFileOperations(proposal.id);
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'The reviewed file operation failed safely.');
    } finally {
      // Every edit waiting now was applied with it; only deletions keep their cards.
      setFileOperationProposals(current => current.filter(item => item.operation === 'delete'));
      setFileOperationActionPending(undefined);
    }
  }

  async function rejectFileOperation(proposal: DesktopFileOperationProposal): Promise<void> {
    if (fileOperationActionPending) return;
    setFileOperationActionPending(proposal.id);
    try {
      await window.vyomara.rejectFileOperation(proposal.id);
      setFileOperationProposals(current => current.filter(item => item.id !== proposal.id));
      setFileOperationConfirmations(current => {
        const next = { ...current };
        delete next[proposal.id];
        return next;
      });
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'The file review could not be dismissed.');
    } finally {
      setFileOperationActionPending(undefined);
    }
  }

  async function decideAction(proposal: DesktopActionProposal, approve: boolean, always = false): Promise<void> {
    if (actionPendingId) return;
    setActionPendingId(proposal.id);
    setRequestError(undefined);
    try {
      if (approve) await window.vyomara.approveAction(proposal.id, always);
      else await window.vyomara.rejectAction(proposal.id);
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'The approval could not be recorded.');
    } finally {
      setActionProposals(current => current.filter(item => item.id !== proposal.id));
      setActionPendingId(undefined);
    }
  }

  Object.assign(app.actions, { approveFileOperation, approveAllFileOperations, rejectFileOperation, decideAction });
}
