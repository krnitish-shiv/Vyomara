/**
 * The rail (code-organisation §5.2, §5.4): Chat, Activity (with a badge for
 * pending approvals), Memory, Twins, History and Settings. The twins are
 * chosen on the twin stage (click or say the name), not here. At the bottom:
 * the Mini Vyom switch (also in Settings) and New conversation.
 */
import type { RefObject } from 'react';

export function SideNav(props: {
  readonly requestPending: boolean;
  readonly chatActive: boolean;
  readonly onShowChat: () => void;
  readonly activityOpen: boolean;
  readonly onToggleActivity: () => void;
  readonly pendingApprovals: number;
  readonly onReviewApprovals: () => void;
  readonly saltanatOpen: boolean;
  readonly saltanatTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleSaltanat: () => void;
  readonly memoriesOpen: boolean;
  readonly memoriesTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleMemories: () => void;
  readonly identityOpen: boolean;
  readonly identityTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleIdentity: () => void;
  readonly historyOpen: boolean;
  readonly historyTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleHistory: () => void;
  readonly onNewChat: () => void;
  readonly assistantName: string;
  readonly pipEnabled: boolean;
  readonly onPipEnabled: (enabled: boolean) => void;
}) {
  const { requestPending, pendingApprovals, assistantName, pipEnabled } = props;
  return (
    <nav className="side-nav" aria-label="Main navigation">
      <div className="side-nav-group">
        <button
          className={`side-nav-item${props.chatActive ? ' side-nav-item-active' : ''}`}
          type="button"
          onClick={props.onShowChat}
          aria-current={props.chatActive ? 'page' : undefined}
          title="Chat: the conversation"
        >
          <span aria-hidden="true">◉</span> <span className="side-nav-text">Chat</span>
        </button>
        <button
          className={`side-nav-item${pendingApprovals > 0 ? ' side-nav-item-review' : ''}`}
          type="button"
          aria-expanded={props.activityOpen}
          onClick={pendingApprovals > 0 ? props.onReviewApprovals : props.onToggleActivity}
          title={pendingApprovals > 0
            ? `Activity: ${pendingApprovals} approval${pendingApprovals === 1 ? '' : 's'} waiting (click to review)`
            : 'Activity: the current task, desks, budget and every step'}
        >
          <span aria-hidden="true">▤</span> <span className="side-nav-text">Activity</span>
          {pendingApprovals > 0
            ? <span className="nav-badge" aria-label={`${pendingApprovals} approval${pendingApprovals === 1 ? '' : 's'} waiting`}>{pendingApprovals}</span>
            : requestPending && <span className="nav-indicator" aria-label="Task running">●</span>}
        </button>
        <button
          ref={props.memoriesTriggerRef}
          className="side-nav-item"
          type="button"
          onClick={props.onToggleMemories}
          aria-expanded={props.memoriesOpen}
          aria-controls={props.memoriesOpen ? 'memories-panel' : undefined}
          title="Memory: what the twins remember"
        >
          <span aria-hidden="true">✦</span> <span className="side-nav-text">Memory</span>
        </button>
        <button
          ref={props.identityTriggerRef}
          className="side-nav-item"
          type="button"
          onClick={props.onToggleIdentity}
          aria-expanded={props.identityOpen}
          aria-controls={props.identityOpen ? 'identity-panel' : undefined}
          title="Twins: identity cards and the evolving self"
        >
          <span aria-hidden="true">❖</span> <span className="side-nav-text">Twins</span>
        </button>
        <button
          ref={props.historyTriggerRef}
          className="side-nav-item"
          type="button"
          onClick={props.onToggleHistory}
          disabled={requestPending}
          aria-expanded={props.historyOpen}
          aria-controls={props.historyOpen ? 'history-panel' : undefined}
          title="History: saved conversations"
        >
          <span aria-hidden="true">◷</span> <span className="side-nav-text">History</span>
        </button>
        <button
          ref={props.saltanatTriggerRef}
          className="side-nav-item"
          type="button"
          onClick={props.onToggleSaltanat}
          aria-expanded={props.saltanatOpen}
          aria-controls={props.saltanatOpen ? 'saltanat-panel' : undefined}
          title="Settings: engines, models, permissions, voices, Mini window and privacy"
        >
          <span aria-hidden="true">♛</span> <span className="side-nav-text">Settings</span>
        </button>
      </div>
<label className="pip-toggle" title={`When on, a small ${assistantName} floats over other apps (VS Code, Chrome …) whenever you leave this window.`}>
        <span className="pip-toggle-icon" aria-hidden="true">
          <svg viewBox="0 0 20 20"><rect x="2.5" y="4" width="15" height="12" rx="2.5" /><rect x="10" y="10" width="6" height="4.5" rx="1.2" className="pip-toggle-icon-fill" /></svg>
        </span>
        <span className="pip-toggle-text">
          <strong>Mini {assistantName}</strong>
          <small>{pipEnabled ? 'Over all apps' : 'Off'}</small>
        </span>
        <input
          className="pip-toggle-input"
          type="checkbox"
          role="switch"
          checked={pipEnabled}
          onChange={event => props.onPipEnabled(event.target.checked)}
          aria-label={`Show Mini ${assistantName} over other apps`}
        />
        <span className="pip-toggle-switch" aria-hidden="true" />
      </label>
      <button className="new-chat-button side-nav-new-chat" type="button" onClick={props.onNewChat} disabled={requestPending}>
        <span aria-hidden="true">＋</span> <span className="side-nav-text">New conversation</span>
      </button>
    </nav>
  );
}
