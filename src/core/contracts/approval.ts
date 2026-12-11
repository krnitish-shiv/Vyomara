/** What needs the owner's approval and the port that asks. */
import type { AppControlAction } from './actions.ts';

/** An action that changes something outside Vyomara and therefore needs the user's approval. */
export type ActionProposal =
  | {
    readonly kind: 'command';
    readonly command: string;
    readonly cwd: string;
    readonly timeoutSeconds: number;
  }
  | { readonly kind: 'application'; readonly application: string; readonly target?: string; readonly line?: number }
  | { readonly kind: 'url'; readonly url: string; readonly application?: string }
  | { readonly kind: 'app-control'; readonly application: string; readonly action: AppControlAction }
  | {
    /** Vyomara itself requests a page or a search; the host receives the URL or query. */
    readonly kind: 'web';
    readonly operation: 'fetch' | 'search';
    readonly target: string;
    readonly host: string;
  }
  | {
    /** A tool on an MCP server the user configured; arguments as JSON text. */
    readonly kind: 'mcp';
    readonly server: string;
    readonly tool: string;
    readonly arguments: string;
  }
  | {
    /** The Mac itself (volume, dark mode, lock, clipboard, keystrokes, …); `detail` says exactly what happens. */
    readonly kind: 'system';
    readonly action: string;
    readonly detail: string;
  }
  | {
    /**
     * Save a skill the owner taught (ADR-0040), shown in full. Never
     * remembered and never approved by full control: it is text that later
     * returns to the model, so the owner reads every word once.
     */
    readonly kind: 'skill';
    /** Desk id or twin id, and how people say it ("Kavach desk", "Vyomara"). */
    readonly owner: string;
    readonly ownerLabel: string;
    readonly name: string;
    readonly when: string;
    readonly steps: readonly string[];
    /** A taught skill with this name already exists and is replaced. */
    readonly replaces: boolean;
  };

/**
 * The user's answer: `false` rejects, `true` approves once, and `'always'`
 * approves and remembers this exact command in this folder for the rest of the
 * app session (commands and web hosts only).
 */
export type ApprovalDecision = boolean | 'always';

export interface ActionApprovalPort {
  /** Resolve truthy only when the user explicitly approves this exact action. */
  request(action: ActionProposal, signal: AbortSignal): Promise<ApprovalDecision>;
}
