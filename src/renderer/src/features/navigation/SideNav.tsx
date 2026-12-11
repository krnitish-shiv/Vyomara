/**
 * The sidebar (code-organisation §5.4), grouped so each thing has one obvious
 * place: the assistant you talk to (pick Vyom or Vyomara, with the twin's
 * mood), the work in progress (Tasks & Activity, Approvals), your data
 * (History, Memory, Twins) and setup (Models, Permissions, Settings). At the
 * bottom: the Mini Vyom switch and New conversation.
 */
import type { Dispatch, ReactNode, RefObject, SetStateAction } from 'react';
import { PERSONAS, type PersonaId } from '../../../../core/persona.ts';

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
  readonly persona: PersonaId;
  readonly assistantName: string;
  readonly personaSaving: boolean;
  readonly personaMenuOpen: boolean;
  readonly setPersonaMenuOpen: Dispatch<SetStateAction<boolean>>;
  readonly personaPickerRef: RefObject<HTMLDivElement | null>;
  readonly personaTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onChoosePersona: (id: PersonaId) => void;
  /** The active twin's mood line, under the picker. */
  readonly mood: ReactNode;
  readonly requestPending: boolean;
  readonly activityOpen: boolean;
  readonly onToggleActivity: () => void;
  readonly pendingApprovals: number;
  readonly onReviewApprovals: () => void;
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
  readonly onNewChat: () => void;
}) {
  const { persona, assistantName, requestPending, pendingApprovals, pipEnabled } = props;
  return (
    <nav className="side-nav" aria-label="Main navigation">
      <div className="side-nav-group">
        <p className="side-nav-label">ASSISTANT</p>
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
        <div className="side-nav-mood">{props.mood}</div>
      </div>

      <div className="side-nav-group">
        <p className="side-nav-label">WORK</p>
        <NavItem
          icon="▤"
          label="Tasks & Activity"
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
          onClick={props.onReviewApprovals}
          {...(pendingApprovals > 0 ? { extraClass: 'side-nav-item-review' } : {})}
        >
          {pendingApprovals > 0 && <span className="nav-indicator" aria-label={`${pendingApprovals} pending`}>●</span>}
        </NavItem>
      </div>

      <div className="side-nav-group">
        <p className="side-nav-label">YOUR DATA</p>
        <NavItem
          icon="◷"
          label="History"
          open={props.historyOpen}
          controls="history-panel"
          disabled={requestPending}
          title="Past conversations: search, resume or delete"
          triggerRef={props.historyTriggerRef}
          onClick={props.onToggleHistory}
        />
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
          title="Identity cards and the evolving self"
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
