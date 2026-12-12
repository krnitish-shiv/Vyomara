/**
 * The sidebar (code-organisation §5.4): one button for every place in the app,
 * as chips (no section labels; small gaps separate work, your data and
 * setup); each opens its page in the right-hand
 * panel. The Mini switch and New conversation sit at the bottom.
 * On top, the assistant picker (Vyom or Vyomara); the twins can also be
 * chosen in the header or by name.
 */
import type { Dispatch, ReactNode, RefObject, SetStateAction } from 'react';
import { PERSONAS, type PersonaId } from '../../../../core/persona.ts';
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
  readonly persona: PersonaId;
  readonly assistantName: string;
  readonly personaSaving: boolean;
  readonly personaMenuOpen: boolean;
  readonly setPersonaMenuOpen: Dispatch<SetStateAction<boolean>>;
  readonly personaPickerRef: RefObject<HTMLDivElement | null>;
  readonly personaTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onChoosePersona: (id: PersonaId) => void;
  readonly requestPending: boolean;
  readonly onNewChat: () => void;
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
  const { persona, assistantName, requestPending, pendingApprovals, pipEnabled } = props;
  return (
    <nav className="side-nav" aria-label="Main navigation">
      <div className="side-nav-group sidebar-assistant">
        <div className="persona-picker" ref={props.personaPickerRef}>
          <button
            ref={props.personaTriggerRef}
            className="side-nav-item persona-current"
            type="button"
            aria-haspopup="menu"
            aria-expanded={props.personaMenuOpen}
            aria-controls={props.personaMenuOpen ? 'persona-menu' : undefined}
            onClick={() => props.setPersonaMenuOpen(open => !open)}
            disabled={props.personaSaving}
            title="Switch between Vyom and Vyomara (or call one by name)"
          >
            <span className={`persona-avatar persona-avatar-${persona}`} aria-hidden="true">{assistantName.charAt(0)}</span>
            <span className="persona-current-name">{assistantName}</span>
            <svg className="persona-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 6.5 8 3.5l3 3M5 9.5l3 3 3-3" /></svg>
          </button>
          {props.personaMenuOpen && (
            <div id="persona-menu" className="persona-menu" role="menu" aria-label="Switch assistant">
              {Object.values(PERSONAS).map(option => (
                <button
                  key={option.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={persona === option.id}
                  className={`persona-menu-item${persona === option.id ? ' persona-menu-item-active' : ''}`}
                  disabled={requestPending && persona !== option.id}
                  onClick={event => {
                    props.setPersonaMenuOpen(false);
                    // Keyboard users get focus back on the picker; a mouse click leaves no ring.
                    if (event.detail === 0) props.personaTriggerRef.current?.focus();
                    props.onChoosePersona(option.id);
                  }}
                >
                  <span className={`persona-avatar persona-avatar-${option.id}`} aria-hidden="true">{option.name.charAt(0)}</span>
                  <span className="persona-menu-text">
                    <strong>{option.name}</strong>
                    <small>{option.gender === 'male' ? 'Male voice' : 'Female voice'}</small>
                  </span>
                  {persona === option.id && <span className="persona-check" aria-hidden="true">✓</span>}
                </button>
              ))}
              {requestPending && <p className="persona-menu-note">Switch after the current task finishes.</p>}
            </div>
          )}
        </div>
      </div>

      <div className="sidebar-sections">
        <div className="side-nav-group">
          {/* While something waits for approval, Activity shows the count and takes you to it. */}
          <NavItem
            icon="▤"
            label="Activity"
            open={props.activityOpen}
            title={pendingApprovals > 0 ? 'Review what is waiting for your approval' : 'The current task, its steps and budget, and tasks waiting in line'}
            {...(pendingApprovals > 0 ? {
              ariaLabel: `Activity: review ${pendingApprovals} pending approval${pendingApprovals === 1 ? '' : 's'}`,
              extraClass: 'side-nav-item-review',
            } : {})}
            onClick={pendingApprovals > 0 ? props.onReviewApprovals : props.onToggleActivity}
          >
            {pendingApprovals > 0
              ? <span className="nav-badge" aria-hidden="true">{pendingApprovals}</span>
              : requestPending && <span className="nav-indicator" aria-label="Task running">●</span>}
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
        <button className="new-chat-button side-nav-new-chat" type="button" onClick={props.onNewChat} disabled={requestPending}>
          <span aria-hidden="true">＋</span> <span className="side-nav-text">New conversation</span>
        </button>
      </div>
    </nav>
  );
}
