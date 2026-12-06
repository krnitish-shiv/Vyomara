/** The History panel: saved conversations on this Mac, grouped by day, searchable, with two-click delete. */
import { useState, type RefObject } from 'react';
import type { DesktopSessionSummary } from '../../../../desktop/contracts.ts';
import { groupSessions, matchesSearch, relativeTime } from './sessions.ts';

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
}) {
  const { sessions } = props;
  const [search, setSearch] = useState('');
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
          <h2 ref={props.headingRef} tabIndex={-1}>History</h2>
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
            {groupSessions(sessions.filter(item => matchesSearch(item, search))).map(group => (
              <section key={group.label} className="history-group" aria-label={group.label}>
                <p className="history-group-title">{group.label}</p>
                <ol className="history-list">
                  {group.sessions.map(session => (
                    <li key={session.id} className={`history-card${session.id === props.currentSessionId ? ' history-card-current' : ''}`}>
                      {confirm === session.id ? (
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
                              <span className="history-card-title-text">{session.title ?? 'Untitled conversation'}</span>
                              {session.id === props.currentSessionId && <span className="history-card-badge">Open now</span>}
                            </span>
                            {session.preview && <span className="history-card-preview">{session.preview}</span>}
                            <span className="history-card-meta">{relativeTime(session.updatedAt)} · {session.messageCount} messages</span>
                          </button>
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
            {search && !sessions.some(item => matchesSearch(item, search)) && (
              <p className="history-message">Nothing matches “{search}”.</p>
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
