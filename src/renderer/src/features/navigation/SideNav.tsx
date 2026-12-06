/**
 * The rail (code-organisation §5.2, §5.4): empire words with English
 * tooltips. Baat (the conversation), Bahi-khata (the ledger, with a badge for
 * pending approvals), Yaad-khana, Pehchaan, Itihaas (history) and Saltanat
 * (engines, models, permissions, Mini window, privacy). The twins are chosen
 * on the twin stage (click or say the name), not here; New conversation sits
 * at the bottom.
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
}) {
  const { requestPending, pendingApprovals } = props;
  return (
    <nav className="side-nav" aria-label="Main navigation">
      <div className="side-nav-group">
        <button
          className={`side-nav-item${props.chatActive ? ' side-nav-item-active' : ''}`}
          type="button"
          onClick={props.onShowChat}
          aria-current={props.chatActive ? 'page' : undefined}
          title="Baat: the conversation"
        >
          <span aria-hidden="true">◉</span> <span className="side-nav-text">Baat</span>
        </button>
        <button
          className={`side-nav-item${pendingApprovals > 0 ? ' side-nav-item-review' : ''}`}
          type="button"
          aria-expanded={props.activityOpen}
          onClick={pendingApprovals > 0 ? props.onReviewApprovals : props.onToggleActivity}
          title={pendingApprovals > 0
            ? `Bahi-khata: ${pendingApprovals} approval${pendingApprovals === 1 ? '' : 's'} waiting (click to review)`
            : 'Bahi-khata: the current task, desks, budget and every step'}
        >
          <span aria-hidden="true">▤</span> <span className="side-nav-text">Bahi-khata</span>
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
          title="Yaad-khana: what the twins remember"
        >
          <span aria-hidden="true">✦</span> <span className="side-nav-text">Yaad-khana</span>
        </button>
        <button
          ref={props.identityTriggerRef}
          className="side-nav-item"
          type="button"
          onClick={props.onToggleIdentity}
          aria-expanded={props.identityOpen}
          aria-controls={props.identityOpen ? 'identity-panel' : undefined}
          title="Pehchaan: identity cards and the evolving self"
        >
          <span aria-hidden="true">❖</span> <span className="side-nav-text">Pehchaan</span>
        </button>
        <button
          ref={props.historyTriggerRef}
          className="side-nav-item"
          type="button"
          onClick={props.onToggleHistory}
          disabled={requestPending}
          aria-expanded={props.historyOpen}
          aria-controls={props.historyOpen ? 'history-panel' : undefined}
          title="Itihaas: saved conversations"
        >
          <span aria-hidden="true">◷</span> <span className="side-nav-text">Itihaas</span>
        </button>
        <button
          ref={props.saltanatTriggerRef}
          className="side-nav-item"
          type="button"
          onClick={props.onToggleSaltanat}
          aria-expanded={props.saltanatOpen}
          aria-controls={props.saltanatOpen ? 'saltanat-panel' : undefined}
          title="Saltanat: engines, models, permissions, Mini window and privacy"
        >
          <span aria-hidden="true">♛</span> <span className="side-nav-text">Saltanat</span>
        </button>
      </div>
      <button className="new-chat-button side-nav-new-chat" type="button" onClick={props.onNewChat} disabled={requestPending}>
        <span aria-hidden="true">＋</span> <span className="side-nav-text">New conversation</span>
      </button>
    </nav>
  );
}
