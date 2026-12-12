/**
 * The sidebar (code-organisation §5.4): one button for every place in the app,
 * grouped as Work, Your data and Setup; each opens its page in the right-hand
 * panel. New chat and search sit on top, the Mini switch at the bottom.
 * The twins are chosen in the header (or by name).
 */
import type { ReactNode, RefObject } from 'react';
import './sidebar.css';

function NavItem(props: {
  readonly icon: string;
  readonly label: string;
  readonly open?: boolean;
  readonly controls?: string;
  readonly disabled?: boolean;
  readonly title?: string;
  readonly ariaLabel?: string;
  readonly triggerRef?: RefObject<HTMLButtonElement | null>;
  readonly onClick: () => void;
  readonly children?: ReactNode;
  readonly extraClass?: string;
}) {
  return (
    <button
      ref={props.triggerRef}
      className={`side-nav-item${props.open ? ' side-nav-item-active' : ''}${props.extraClass ? ` ${props.extraClass}` : ''}`}
      type="button"
      onClick={props.onClick}
      disabled={props.disabled}
      aria-expanded={props.open}
      aria-controls={props.open ? props.controls : undefined}
      title={props.title}
      aria-label={props.ariaLabel}
    >
      <span className="side-nav-icon" aria-hidden="true">{props.icon}</span>
      <span className="side-nav-text">{props.label}</span>
      {props.children}
    </button>
  );
}

export function SideNav(props: {
  readonly assistantName: string;
  readonly requestPending: boolean;
  readonly onNewChat: () => void;
  readonly onSearch: () => void;
  readonly activityOpen: boolean;
  readonly onToggleActivity: () => void;
  readonly pendingApprovals: number;
  readonly onReviewApprovals: () => void;
  readonly conversationCount: number;
  readonly historyOpen: boolean;
  readonly historyTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleHistory: () => void;
  readonly memoriesOpen: boolean;
  readonly memoriesTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleMemories: () => void;
  readonly identityOpen: boolean;
  readonly identityTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleIdentity: () => void;
  readonly modelsOpen: boolean;
  readonly onToggleModels: () => void;
  readonly permissionsOpen: boolean;
  readonly permissionsTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onTogglePermissions: () => void;
  readonly saltanatOpen: boolean;
  readonly saltanatTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleSaltanat: () => void;
  readonly pipEnabled: boolean;
  readonly onPipEnabled: (enabled: boolean) => void;
}) {
  const { assistantName, requestPending, pendingApprovals, pipEnabled } = props;
  return (
    <nav className="side-nav" aria-label="Main navigation">
      <div className="sidebar-top">
        <button className="new-chat-button side-nav-new-chat" type="button" onClick={props.onNewChat} disabled={requestPending} title="New conversation" aria-label="New conversation">
          <span aria-hidden="true">＋</span> <span className="side-nav-text">New chat</span>
        </button>
        <button className="sidebar-search" type="button" onClick={props.onSearch} aria-label="Search and commands" title="Search conversations, memories and commands (⌘K)">
          <span aria-hidden="true">⌕</span>
        </button>
      </div>

      <div className="sidebar-sections">
        <div className="side-nav-group">
          <p className="side-nav-label">WORK</p>
          <NavItem
            icon="▤"
            label="Activity"
            open={props.activityOpen}
            title="The current task, its steps and budget, and tasks waiting in line"
            onClick={props.onToggleActivity}
          >
            {requestPending && <span className="nav-indicator" aria-label="Task running">●</span>}
          </NavItem>
          <NavItem
            icon="◇"
            label="Approvals"
            disabled={pendingApprovals === 0}
            ariaLabel={pendingApprovals > 0
              ? `Review ${pendingApprovals} pending approval${pendingApprovals === 1 ? '' : 's'}`
              : 'No pending approvals'}
            title={pendingApprovals > 0 ? 'Review what is waiting for your approval' : 'Nothing is waiting for your approval'}
            onClick={props.onReviewApprovals}
            {...(pendingApprovals > 0 ? { extraClass: 'side-nav-item-review' } : {})}
          >
            {pendingApprovals > 0 && <span className="nav-badge" aria-hidden="true">{pendingApprovals}</span>}
          </NavItem>
          <NavItem
            icon="◷"
            label="Conversations"
            open={props.historyOpen}
            controls="history-panel"
            title="Your conversations and projects: open, pin, rename, search or delete"
            triggerRef={props.historyTriggerRef}
            onClick={props.onToggleHistory}
          >
            {props.conversationCount > 0 && <span className="nav-count" aria-hidden="true">{props.conversationCount}</span>}
          </NavItem>
        </div>

        <div className="side-nav-group">
          <p className="side-nav-label">YOUR DATA</p>
          <NavItem
            icon="✦"
            label="Memory"
            open={props.memoriesOpen}
            controls="memories-panel"
            title="What the twins remember, their diaries and the skills you taught"
            triggerRef={props.memoriesTriggerRef}
            onClick={props.onToggleMemories}
          />
          <NavItem
            icon="❖"
            label="Twins"
            open={props.identityOpen}
            controls="identity-panel"
            title="Identity cards, mood and the evolving self"
            triggerRef={props.identityTriggerRef}
            onClick={props.onToggleIdentity}
          />
        </div>

        <div className="side-nav-group">
          <p className="side-nav-label">SETUP</p>
          <NavItem
            icon="◎"
            label="Models"
            open={props.modelsOpen}
            disabled={requestPending}
            title="Choose, download and tune local models"
            onClick={props.onToggleModels}
          />
          <NavItem
            icon="✓"
            label="Permissions"
            open={props.permissionsOpen}
            controls="permissions-panel"
            title="Full control, saved permissions and the cloud helper"
            triggerRef={props.permissionsTriggerRef}
            onClick={props.onTogglePermissions}
          />
          <NavItem
            icon="⚙"
            label="Settings"
            open={props.saltanatOpen}
            controls="saltanat-panel"
            title="Engines, work mode, voices, privacy and the introduction"
            triggerRef={props.saltanatTriggerRef}
            onClick={props.onToggleSaltanat}
          />
        </div>
      </div>

      <div className="sidebar-footer">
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
      </div>
    </nav>
  );
}
