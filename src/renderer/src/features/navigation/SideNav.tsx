/**
 * The left navigation: the twin picker, Bahi-khata, Approvals, the
 * panels (Models, Permissions, Memories, Pehchaan, History), the Mini toggle and New
 * conversation. The redesign replaces it with the rail (code-organisation §5.4).
 */
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { PERSONAS, type PersonaId } from '../../../../core/persona.ts';

export function SideNav(props: {
  readonly persona: PersonaId;
  readonly assistantName: string;
  readonly personaMenuOpen: boolean;
  readonly setPersonaMenuOpen: Dispatch<SetStateAction<boolean>>;
  readonly personaSaving: boolean;
  readonly personaPickerRef: RefObject<HTMLDivElement | null>;
  readonly personaTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onChoosePersona: (id: PersonaId) => void;
  readonly requestPending: boolean;
  readonly activityOpen: boolean;
  readonly onToggleActivity: () => void;
  readonly pendingApprovals: number;
  readonly onReviewApprovals: () => void;
  readonly saltanatOpen: boolean;
  readonly saltanatTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleSaltanat: () => void;
  readonly modelsOpen: boolean;
  readonly onToggleModels: () => void;
  readonly permissionsOpen: boolean;
  readonly permissionsTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onTogglePermissions: () => void;
  readonly memoriesOpen: boolean;
  readonly memoriesTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleMemories: () => void;
  readonly identityOpen: boolean;
  readonly identityTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleIdentity: () => void;
  readonly historyOpen: boolean;
  readonly historyTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleHistory: () => void;
  readonly pipEnabled: boolean;
  readonly onPipEnabled: (enabled: boolean) => void;
  readonly onNewChat: () => void;
}) {
  const { persona, assistantName, requestPending, pendingApprovals, pipEnabled } = props;
  return (
    <nav className="side-nav" aria-label="Main navigation">
      <div className="side-nav-group">
        <p className="side-nav-label">ASSISTANT</p>
        {/* One tab: the current assistant; tap it to switch between Vyom and Vyomara. */}
        <div className="persona-picker" ref={props.personaPickerRef}>
          <button
            ref={props.personaTriggerRef}
            className="side-nav-item side-nav-item-active persona-current"
            type="button"
            aria-current="page"
            aria-haspopup="menu"
            aria-expanded={props.personaMenuOpen}
            aria-controls={props.personaMenuOpen ? 'persona-menu' : undefined}
            onClick={() => props.setPersonaMenuOpen(open => !open)}
            disabled={props.personaSaving}
            title="Switch assistant"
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
                    // Keyboard users get focus back on the tab; a mouse click leaves no ring.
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
        <button
          className="side-nav-item"
          type="button"
          aria-expanded={props.activityOpen}
          onClick={props.onToggleActivity}
          title="Bahi-khata: the current task, desks, budget and every step"
        >
          <span aria-hidden="true">▤</span> <span className="side-nav-text">Bahi-khata</span>
          {requestPending && <span className="nav-indicator" aria-label="Task running">●</span>}
        </button>
        <button
          className={`side-nav-item${pendingApprovals > 0 ? ' side-nav-item-review' : ''}`}
          type="button"
          onClick={props.onReviewApprovals}
          disabled={pendingApprovals === 0}
          aria-label={pendingApprovals > 0
            ? `Review ${pendingApprovals} pending approval${pendingApprovals === 1 ? '' : 's'}`
            : 'No pending approvals'}
        >
          <span aria-hidden="true">◇</span> <span className="side-nav-text">Approvals</span>
          {pendingApprovals > 0 &&
            <span className="nav-indicator" aria-label={`${pendingApprovals} pending`}>●</span>}
        </button>
      </div>
      <div className="side-nav-group">
        <p className="side-nav-label">YOUR DATA</p>
        <button
          ref={props.saltanatTriggerRef}
          className="side-nav-item"
          type="button"
          onClick={props.onToggleSaltanat}
          aria-expanded={props.saltanatOpen}
          aria-controls={props.saltanatOpen ? 'saltanat-panel' : undefined}
          title="Saltanat: engines, settings and privacy in one place"
        >
          <span aria-hidden="true">♛</span> <span className="side-nav-text">Saltanat</span>
        </button>
        <button
          className="side-nav-item"
          type="button"
          onClick={props.onToggleModels}
          disabled={requestPending}
          aria-expanded={props.modelsOpen}
        >
          <span aria-hidden="true">◎</span> <span className="side-nav-text">Models</span>
        </button>
        <button
          ref={props.permissionsTriggerRef}
          className="side-nav-item"
          type="button"
          onClick={props.onTogglePermissions}
          aria-expanded={props.permissionsOpen}
          aria-controls={props.permissionsOpen ? 'permissions-panel' : undefined}
        >
          <span aria-hidden="true">✓</span> <span className="side-nav-text">Permissions</span>
        </button>
        <button
          ref={props.memoriesTriggerRef}
          className="side-nav-item"
          type="button"
          onClick={props.onToggleMemories}
          aria-expanded={props.memoriesOpen}
          aria-controls={props.memoriesOpen ? 'memories-panel' : undefined}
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
          title="Identity cards"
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
        >
          <span aria-hidden="true">◷</span> <span className="side-nav-text">History</span>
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
