/**
 * The sidebar's projects and conversations: projects (click to filter),
 * pinned first, then by day. Each row opens its conversation; on hover it can
 * be pinned, renamed in place, or deleted (a second click confirms).
 */
import { useState, type RefObject } from 'react';
import type { DesktopSessionSummary } from '../../../../desktop/contracts.ts';
import { sidebarGroups, sidebarProjects } from './sidebar.ts';

function ConversationRow(props: {
  readonly session: DesktopSessionSummary;
  readonly active: boolean;
  readonly disabled: boolean;
  readonly onOpen: () => void;
  readonly onPin: () => void;
  readonly onRename: (title: string) => void;
  readonly onDelete: () => void;
}) {
  const { session } = props;
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState('');
  const [confirming, setConfirming] = useState(false);
  const title = session.title ?? 'New conversation';
  if (renaming) {
    return (
      <li className="sidebar-conversation sidebar-conversation-editing">
        <input
          className="sidebar-rename"
          aria-label="Conversation name"
          value={draft}
          maxLength={120}
          autoFocus
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') { props.onRename(draft); setRenaming(false); }
            if (event.key === 'Escape') setRenaming(false);
          }}
          onBlur={() => setRenaming(false)}
        />
      </li>
    );
  }
  return (
    <li className={`sidebar-conversation${props.active ? ' sidebar-conversation-active' : ''}`} onMouseLeave={() => setConfirming(false)}>
      <button className="sidebar-conversation-open" type="button" onClick={props.onOpen} disabled={props.disabled} title={session.preview ?? title} aria-current={props.active ? 'page' : undefined}>
        {session.pinned && <span className="sidebar-pin-mark" aria-label="Pinned">•</span>}
        <span className="sidebar-conversation-title">{title}</span>
      </button>
      <span className="sidebar-conversation-actions">
        {confirming ? (
          <button type="button" className="sidebar-action sidebar-action-danger" onClick={props.onDelete} aria-label={`Confirm deleting ${title}`}>Delete</button>
        ) : (
          <>
            <button type="button" className="sidebar-action" onClick={props.onPin} aria-label={session.pinned ? `Unpin ${title}` : `Pin ${title}`} title={session.pinned ? 'Unpin' : 'Pin'}>{session.pinned ? '◆' : '◇'}</button>
            <button type="button" className="sidebar-action" onClick={() => { setDraft(session.title ?? ''); setRenaming(true); }} aria-label={`Rename ${title}`} title="Rename">✎</button>
            <button type="button" className="sidebar-action" onClick={() => setConfirming(true)} disabled={props.disabled} aria-label={`Delete ${title}`} title="Delete">✕</button>
          </>
        )}
      </span>
    </li>
  );
}

export function SidebarConversations(props: {
  readonly sessions: readonly DesktopSessionSummary[];
  readonly activeSessionId: string | undefined;
  readonly busy: boolean;
  readonly onOpen: (id: string) => void;
  readonly onPin: (id: string, pinned: boolean) => void;
  readonly onRename: (id: string, title: string) => void;
  readonly onDelete: (id: string) => void;
  readonly onAllHistory: () => void;
  readonly allHistoryRef: RefObject<HTMLButtonElement | null>;
  readonly historyOpen: boolean;
}) {
  const [project, setProject] = useState<string>();
  const projects = sidebarProjects(props.sessions);
  const groups = sidebarGroups(props.sessions, project);
  return (
    <div className="sidebar-conversations">
      {projects.length > 0 && (
        <div className="side-nav-group">
          <p className="side-nav-label">PROJECTS</p>
          <ul className="sidebar-projects">
            {projects.map(item => (
              <li key={item.path}>
                <button
                  type="button"
                  className={`sidebar-project${project === item.path ? ' sidebar-project-active' : ''}`}
                  aria-pressed={project === item.path}
                  title={item.path}
                  onClick={() => setProject(current => (current === item.path ? undefined : item.path))}
                >
                  <span aria-hidden="true">▸</span>
                  <span className="sidebar-project-name">{item.name}</span>
                  <span className="sidebar-project-count">{item.count}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="side-nav-group sidebar-history">
        <p className="side-nav-label">{project ? 'CONVERSATIONS IN PROJECT' : 'CONVERSATIONS'}</p>
        {groups.length === 0 ? (
          <p className="sidebar-empty">Your conversations appear here.</p>
        ) : groups.map(group => (
          <section key={group.label} className="sidebar-day" aria-label={group.label}>
            <p className="sidebar-day-label">{group.label}</p>
            <ul>
              {group.sessions.map(session => (
                <ConversationRow
                  key={session.id}
                  session={session}
                  active={session.id === props.activeSessionId}
                  disabled={props.busy}
                  onOpen={() => props.onOpen(session.id)}
                  onPin={() => props.onPin(session.id, !session.pinned)}
                  onRename={title => props.onRename(session.id, title)}
                  onDelete={() => props.onDelete(session.id)}
                />
              ))}
            </ul>
          </section>
        ))}
        <button ref={props.allHistoryRef} type="button" className="sidebar-all-history" onClick={props.onAllHistory} aria-expanded={props.historyOpen} aria-controls={props.historyOpen ? 'history-panel' : undefined}>All history →</button>
      </div>
    </div>
  );
}
