/**
 * The Conversations panel: saved conversations on this Mac, filtered by
 * project, pinned first and then by day, searchable; each can be pinned,
 * renamed in place or deleted (two clicks).
 */
import { useState, type RefObject } from 'react';
import type { DesktopSessionSummary } from '../../../../desktop/contracts.ts';
import { groupSessions, matchesSearch, relativeTime, sessionProjects } from './sessions.ts';

export function HistoryPanel(props: {
  readonly sessions: readonly DesktopSessionSummary[];
  readonly currentSessionId: string | undefined;
  readonly loading: boolean;
  readonly error: string | undefined;
  readonly notice: string | undefined;
  /** A request is running: opening and deleting wait. */
  readonly busy: boolean;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly onClose: () => void;
  readonly onOpen: (id: string) => void;
  readonly onDelete: (ids: readonly string[]) => Promise<void>;
  readonly onPin: (id: string, pinned: boolean) => void;
  readonly onRename: (id: string, title: string) => void;
}) {
  const { sessions } = props;
  const [search, setSearch] = useState('');
  const [project, setProject] = useState<string>();
  /** The conversation being renamed, and the name typed so far. */
  const [renaming, setRenaming] = useState<{ id: string; draft: string }>();
  const projects = sessionProjects(sessions);
  const shown = sessions.filter(item => (project === undefined || item.project === project) && matchesSearch(item, search));
  /** A session id, or "all", waiting for the second click. */
  const [confirm, setConfirm] = useState<string>();
  const busy = props.loading || props.busy;

  async function remove(ids: readonly string[]): Promise<void> {
    await props.onDelete(ids);
    setConfirm(undefined);
  }

  return (
    <aside id="history-panel" className="activity-panel history-panel" aria-label="Saved conversations">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">ON THIS MAC</p>
          <h2 ref={props.headingRef} tabIndex={-1}>Conversations</h2>
        </div>
        <button className="history-close" type="button" onClick={props.onClose}>
          Close
        </button>
      </div>
      <div className="history-content" aria-live="polite">
        {props.loading && sessions.length === 0 ? (
          <p className="history-message" role="status">Loading saved conversations…</p>
        ) : props.error ? (
          <p className="history-message history-error" role="alert">{props.error}</p>
        ) : sessions.length === 0 ? (
          <div className="history-empty">
            <span aria-hidden="true">✦</span>
            <p>No conversations yet.</p>
            <small>Type below or press the orb. Every conversation is saved here, on this Mac.</small>
          </div>
        ) : (
          <>
            <input
              className="history-search"
              type="search"
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder={`Search ${sessions.length} conversation${sessions.length === 1 ? '' : 's'}…`}
              aria-label="Search conversations"
            />
            {projects.length > 0 && (
              <div className="history-projects" role="group" aria-label="Projects">
                <button type="button" className={`history-project${project === undefined ? ' history-project-active' : ''}`} aria-pressed={project === undefined} onClick={() => setProject(undefined)}>All</button>
                {projects.map(item => (
                  <button
                    key={item.path}
                    type="button"
                    className={`history-project${project === item.path ? ' history-project-active' : ''}`}
                    aria-pressed={project === item.path}
                    title={item.path}
                    onClick={() => setProject(current => (current === item.path ? undefined : item.path))}
                  >
                    <span aria-hidden="true">▸</span> {item.name} <small>{item.count}</small>
                  </button>
                ))}
              </div>
            )}
            {groupSessions(shown).map(group => (
              <section key={group.label} className="history-group" aria-label={group.label}>
                <p className="history-group-title">{group.label}</p>
                <ol className="history-list">
                  {group.sessions.map(session => (
                    <li key={session.id} className={`history-card${session.id === props.currentSessionId ? ' history-card-current' : ''}`}>
                      {renaming?.id === session.id ? (
                        <input
                          className="history-rename"
                          aria-label="Conversation name"
                          value={renaming.draft}
                          maxLength={120}
                          autoFocus
                          onChange={event => setRenaming({ id: session.id, draft: event.target.value })}
                          onKeyDown={event => {
                            if (event.key === 'Enter') { props.onRename(session.id, renaming.draft); setRenaming(undefined); }
                            if (event.key === 'Escape') { event.stopPropagation(); setRenaming(undefined); }
                          }}
                          onBlur={() => setRenaming(undefined)}
                        />
                      ) : confirm === session.id ? (
                        <div className="history-card-confirm">
                          <span>Delete “{session.title ?? 'this conversation'}”?</span>
                          <div>
                            <button className="history-danger" type="button" onClick={() => void remove([session.id])} disabled={busy}>Delete</button>
                            <button className="file-operation-reject" type="button" onClick={() => setConfirm(undefined)}>Cancel</button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <button
                            className="history-card-open"
                            type="button"
                            onClick={() => props.onOpen(session.id)}
                            disabled={busy}
                            title="Open and continue this conversation"
                          >
                            <span className="history-card-title">
                              {session.pinned && <span className="history-pin-mark" aria-label="Pinned">◆</span>}
                              <span className="history-card-title-text">{session.title ?? 'Untitled conversation'}</span>
                              {session.id === props.currentSessionId && <span className="history-card-badge">Open now</span>}
                            </span>
                            {session.preview && <span className="history-card-preview">{session.preview}</span>}
                            <span className="history-card-meta">{relativeTime(session.updatedAt)} · {session.messageCount} messages</span>
                          </button>
                          <span className="history-card-actions">
                            <button
                              className="history-card-action"
                              type="button"
                              onClick={() => props.onPin(session.id, !session.pinned)}
                              aria-label={`${session.pinned ? 'Unpin' : 'Pin'}: ${session.title ?? 'conversation'}`}
                              title={session.pinned ? 'Unpin' : 'Pin to the top'}
                            >{session.pinned ? '◆' : '◇'}</button>
                            <button
                              className="history-card-action"
                              type="button"
                              onClick={() => setRenaming({ id: session.id, draft: session.title ?? '' })}
                              aria-label={`Rename: ${session.title ?? 'conversation'}`}
                              title="Rename"
                            >✎</button>
                          </span>
                          <button
                            className="history-card-delete"
                            type="button"
                            onClick={() => setConfirm(session.id)}
                            disabled={busy}
                            aria-label={`Delete: ${session.title ?? 'conversation'}`}
                            title="Delete this conversation"
                          >
                            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.6 8.5h4.8l.6-8.5" /></svg>
                          </button>
                        </>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            ))}
            {shown.length === 0 && (search || project) && (
              <p className="history-message">{search ? `Nothing matches “${search}”.` : 'No conversations in this project.'}</p>
            )}
            <div className="history-clear">
              {confirm === 'all' ? (
                <>
                  <span>Delete all {sessions.length} conversations?</span>
                  <button className="history-danger" type="button" onClick={() => void remove(sessions.map(item => item.id))} disabled={busy}>Delete all</button>
                  <button className="file-operation-reject" type="button" onClick={() => setConfirm(undefined)}>Cancel</button>
                </>
              ) : (
                <button className="history-clear-button" type="button" onClick={() => setConfirm('all')} disabled={busy}>
                  Delete all history
                </button>
              )}
            </div>
          </>
        )}
        {props.notice && <p className="history-notice" role="status">{props.notice}</p>}
      </div>
      <p className="history-privacy">Saved on this Mac until you delete it.</p>
    </aside>
  );
}
