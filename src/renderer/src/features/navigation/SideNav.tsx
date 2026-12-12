/**
 * The sidebar (code-organisation §5.4), built around daily use: New
 * conversation and search at the top; Activity (the running task, a badge for
 * approvals); the projects and conversations (pinned first, by day); the
 * Saltanat (Memory); and at the bottom the Mini Vyom switch and Settings
 * (models, permissions, voices, engines, the twins' identity, privacy).
 * The twins are chosen on the stage (header and welcome) or by name.
 */
import type { ReactNode, RefObject } from 'react';
import type { DesktopSessionSummary } from '../../../../desktop/contracts.ts';
import { SidebarConversations } from './SidebarConversations.tsx';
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
      <span aria-hidden="true">{props.icon}</span> <span className="side-nav-text">{props.label}</span>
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
  readonly sessions: readonly DesktopSessionSummary[];
  readonly activeSessionId: string | undefined;
  readonly onOpenSession: (id: string) => void;
  readonly onPinSession: (id: string, pinned: boolean) => void;
  readonly onRenameSession: (id: string, title: string) => void;
  readonly onDeleteSession: (id: string) => void;
  readonly historyOpen: boolean;
  readonly historyTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleHistory: () => void;
  readonly memoriesOpen: boolean;
  readonly memoriesTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleMemories: () => void;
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
        <button className="new-chat-button side-nav-new-chat" type="button" onClick={props.onNewChat} disabled={requestPending} title="New conversation (⌘N)" aria-label="New conversation">
          <span aria-hidden="true">＋</span> <span className="side-nav-text">New chat</span>
        </button>
        <button className="sidebar-search" type="button" onClick={props.onSearch} aria-label="Search and commands" title="Search conversations, memories and commands (⌘K)">
          <span aria-hidden="true">⌕</span>
        </button>
      </div>

      <div className="side-nav-group">
        <NavItem
          icon="▤"
          label="Activity"
          open={props.activityOpen}
          title={pendingApprovals > 0 ? 'Review what is waiting for your approval' : 'The current task, its steps, and tasks waiting in line'}
          {...(pendingApprovals > 0 ? { ariaLabel: `Activity: ${pendingApprovals} approval${pendingApprovals === 1 ? '' : 's'} waiting` } : {})}
          onClick={pendingApprovals > 0 ? props.onReviewApprovals : props.onToggleActivity}
          {...(pendingApprovals > 0 ? { extraClass: 'side-nav-item-review' } : {})}
        >
          {pendingApprovals > 0
            ? <span className="nav-badge" aria-hidden="true">{pendingApprovals}</span>
            : requestPending && <span className="nav-indicator" aria-label="Task running">●</span>}
        </NavItem>
      </div>

      <SidebarConversations
        sessions={props.sessions}
        activeSessionId={props.activeSessionId}
        busy={requestPending}
        onOpen={props.onOpenSession}
        onPin={props.onPinSession}
        onRename={props.onRenameSession}
        onDelete={props.onDeleteSession}
        onAllHistory={props.onToggleHistory}
        allHistoryRef={props.historyTriggerRef}
        historyOpen={props.historyOpen}
      />

      <div className="side-nav-group">
        <p className="side-nav-label">SALTANAT</p>
        <NavItem
          icon="✦"
          label="Memory"
          open={props.memoriesOpen}
          controls="memories-panel"
          title="What the twins remember, their diaries and the skills you taught"
          triggerRef={props.memoriesTriggerRef}
          onClick={props.onToggleMemories}
        />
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
        <NavItem
          icon="⚙"
          label="Settings"
          open={props.saltanatOpen}
          controls="saltanat-panel"
          title="Models, permissions, voices, engines, the twins' identity and privacy"
          triggerRef={props.saltanatTriggerRef}
          onClick={props.onToggleSaltanat}
          extraClass="sidebar-settings"
        />
      </div>
    </nav>
  );
}
