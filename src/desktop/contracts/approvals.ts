/** IPC contract: File-change and action approvals, standing permissions, and undo. */
import type { ActionProposal } from '../../core/contracts/approval.ts';

export type FileOperationKind = 'create-file' | 'create-directory' | 'edit-file' | 'delete';

export interface FileOperationRequest {
  readonly operation: FileOperationKind;
  readonly path: string;
  readonly content?: string;
  readonly replacement?: TextReplacement;
  /** Several replacements applied in order to one file, reviewed as one diff (multi_edit). */
  readonly replacements?: readonly TextReplacement[];
}

export interface TextReplacement {
  readonly find: string;
  readonly replace: string;
  /** Replace every occurrence instead of requiring exactly one. */
  readonly all?: true;
}

export interface DesktopFileOperationProposal {
  readonly id: string;
  readonly operation: FileOperationKind;
  readonly path: string;
  readonly targetType: 'file' | 'directory';
  readonly currentContent?: string;
  readonly proposedContent?: string;
}

/** A command, application launch, or web page awaiting the user's approval. */
export type DesktopActionProposal = ActionProposal & { readonly id: string };

/** A permission granted once that skips future approvals for that kind of action. */
export interface DesktopPermission {
  readonly id: string;
  readonly kind: string;
  readonly label: string;
}

export interface DesktopPermissions {
  readonly grants: readonly DesktopPermission[];
  /** The twins act without asking; only deletions and dangerous commands still ask. */
  readonly fullControl: boolean;
}

export type FileOperationResult =
  | { readonly status: 'applied' }
  | { readonly status: 'rejected' };

export interface FileOperationApprovalPort {
  request(request: FileOperationRequest, signal: AbortSignal): Promise<FileOperationResult>;
}

export interface DesktopUndoStatus {
  readonly available: boolean;
  /** The request whose changes would be undone. */
  readonly requestId?: string;
  readonly paths: readonly string[];
}

export interface DesktopUndoResult {
  readonly restored: readonly string[];
  /** Files the assistant had created; undoing moved them to the Trash. */
  readonly movedToTrash: readonly string[];
  readonly skipped: readonly { readonly path: string; readonly reason: string }[];
}
