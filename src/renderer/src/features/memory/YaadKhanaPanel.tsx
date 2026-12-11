import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import type { DesktopMemory } from '../../../../desktop/contracts.ts';
import { DiaryView } from './DiaryView.tsx';
import { TaughtSkillsView } from './TaughtSkillsView.tsx';
import { diaryFor, groupsFor, provenance, TWIN_NAME, type Twin } from './yaad-khana.ts';
import './memory.css';

const TWINS: readonly Twin[] = ['vyom', 'vyomara'];

/**
 * Yaad-khana: everything the twins remember, one tab per twin (what that twin
 * can read), grouped into Niji (its private vault), About the twin, About
 * you, and projects, plus a Diary view (the twin's nightly entries, which the
 * owner can read, hide or forget). Each item shows who heard it, when, and how. The owner
 * can edit, pin and forget items, see and delete the skills they taught (Hunar), forget everything learned today (two
 * clicks) and export everything. The owner may open both vaults; the twins
 * cannot read each other's.
 */
export function YaadKhanaPanel({
  headingRef,
  onClose,
  initialTwin = 'vyom',
}: {
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly onClose: () => void;
  readonly initialTwin?: Twin;
}) {
  const [memories, setMemories] = useState<readonly DesktopMemory[]>();
  const [twin, setTwin] = useState<Twin>(initialTwin);
  const [view, setView] = useState<'memories' | 'diary' | 'skills'>('memories');
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [confirmToday, setConfirmToday] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ readonly id: string; readonly text: string }>();
  const tabRefs = useRef<Partial<Record<Twin, HTMLButtonElement | null>>>({});

  useEffect(() => {
    headingRef.current?.focus();
    window.vyomara.listMemories().then(setMemories).catch(cause => {
      setError(cause instanceof Error ? cause.message : 'Memories could not be loaded.');
    });
  }, []);

  /** Runs a change and shows the new list; returns it, or undefined after showing the error. */
  async function run(action: () => Promise<readonly DesktopMemory[]>, failure: string): Promise<readonly DesktopMemory[] | undefined> {
    setError(undefined);
    setNotice(undefined);
    try {
      const next = await action();
      setMemories(next);
      return next;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : failure);
      return undefined;
    }
  }

  async function saveEdit(): Promise<void> {
    if (!editing) return;
    setBusy(true);
    const saved = await run(() => window.vyomara.editMemory(editing.id, editing.text), 'The memory could not be changed.');
    setBusy(false);
    if (saved) {
      setEditing(undefined);
      setNotice('Memory updated.');
    }
  }

  async function forgetToday(): Promise<void> {
    setBusy(true);
    const before = memories?.length ?? 0;
    const after = await run(() => window.vyomara.forgetMemoriesToday(), 'Today’s memories could not be forgotten.');
    setConfirmToday(false);
    setBusy(false);
    if (after) {
      const count = Math.max(0, before - after.length);
      setNotice(count === 1 ? 'Forgot 1 memory from today.' : `Forgot ${count} memories from today.`);
    }
  }

  async function exportAll(): Promise<void> {
    setError(undefined);
    setNotice(undefined);
    setBusy(true);
    try {
      const result = await window.vyomara.exportMemories();
      if (result.status === 'exported') setNotice('Memories exported.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The memories could not be exported.');
    } finally {
      setBusy(false);
    }
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const next = event.key === 'Home' ? 'vyom' : event.key === 'End' ? 'vyomara' : twin === 'vyom' ? 'vyomara' : 'vyom';
    setTwin(next);
    tabRefs.current[next]?.focus();
  }

  const groups = memories ? groupsFor(twin, memories) : [];
  const count = (option: Twin) => memories?.filter(memory => memory.visibleTo.includes(option) && memory.kind !== 'diary').length ?? 0;
  const diaryCount = memories ? diaryFor(twin, memories).length : 0;

  const row = (memory: DesktopMemory) => {
    const isEditing = editing?.id === memory.id;
    return (
      <li key={memory.id} className={`permission-row memory-row${memory.pinned ? ' memory-pinned' : ''}`}>
        <div className="memory-body">
          {isEditing ? (
            <form className="memory-edit" onSubmit={event => { event.preventDefault(); void saveEdit(); }}>
              <input
                aria-label="Memory text"
                value={editing.text}
                maxLength={300}
                autoFocus
                onChange={event => setEditing({ id: memory.id, text: event.target.value })}
                onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setEditing(undefined); } }}
              />
              <button className="model-use" type="submit" disabled={busy || editing.text.trim() === ''}>Save</button>
              <button className="file-operation-reject" type="button" onClick={() => setEditing(undefined)}>Cancel</button>
            </form>
          ) : (
            <span className="memory-text">
              {memory.pinned && <span className="memory-pin-mark" aria-label="Pinned" role="img">📌</span>}
              {memory.text}
            </span>
          )}
          <small className="memory-provenance">{provenance(memory)}</small>
        </div>
        {!isEditing && (
          <div className="memory-row-actions">
            <button
              className="history-delete"
              type="button"
              aria-pressed={memory.pinned}
              onClick={() => void run(() => window.vyomara.pinMemory(memory.id, !memory.pinned), 'The memory could not be pinned.')}
              aria-label={`${memory.pinned ? 'Unpin' : 'Pin'}: ${memory.text}`}
            >
              {memory.pinned ? 'Unpin' : 'Pin'}
            </button>
            <button className="history-delete" type="button" onClick={() => setEditing({ id: memory.id, text: memory.text })} aria-label={`Edit: ${memory.text}`}>
              Edit
            </button>
            <button
              className="history-delete"
              type="button"
              onClick={() => void run(() => window.vyomara.forgetMemory(memory.id), 'The memory could not be removed.')}
              aria-label={`Forget: ${memory.text}`}
            >
              Forget
            </button>
          </div>
        )}
      </li>
    );
  };

  return (
    <aside id="memories-panel" className="activity-panel permissions-panel" aria-label="Yaad-khana">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">WHAT THE TWINS REMEMBER</p>
          <h2 ref={headingRef} tabIndex={-1}>Yaad-khana</h2>
        </div>
        <button className="history-close" type="button" onClick={onClose}>Close</button>
      </div>
      <div className="history-content" aria-live="polite">
        <div className="model-segmented memory-tabs" role="tablist" aria-label="Twin">
          {TWINS.map(option => (
            <button
              key={option}
              ref={element => { tabRefs.current[option] = element; }}
              id={`memory-tab-${option}`}
              type="button"
              role="tab"
              aria-selected={twin === option}
              aria-controls="memory-tabpanel"
              tabIndex={twin === option ? 0 : -1}
              className={twin === option ? 'model-segment-active' : ''}
              onClick={() => setTwin(option)}
              onKeyDown={onTabKey}
            >
              {TWIN_NAME[option]}{memories ? ` (${count(option)})` : ''}
            </button>
          ))}
        </div>
        <div className="model-segmented memory-views" role="group" aria-label="Show">
          <button type="button" className={view === 'memories' ? 'model-segment-active' : ''} aria-pressed={view === 'memories'} onClick={() => setView('memories')}>
            Yaadein
          </button>
          <button type="button" className={view === 'diary' ? 'model-segment-active' : ''} aria-pressed={view === 'diary'} onClick={() => setView('diary')}>
            Diary{memories ? ` (${diaryCount})` : ''}
          </button>
          <button type="button" className={view === 'skills' ? 'model-segment-active' : ''} aria-pressed={view === 'skills'} onClick={() => setView('skills')} title="Skills you taught the twins and desks">
            Hunar
          </button>
        </div>
        <div id="memory-tabpanel" role="tabpanel" aria-labelledby={`memory-tab-${twin}`}>
          {view === 'skills' ? (
            <TaughtSkillsView />
          ) : memories && view === 'diary' ? (
            <DiaryView
              twin={twin}
              memories={memories}
              busy={busy}
              onHide={(id, hidden) => void run(() => window.vyomara.hideMemory(id, hidden), 'The diary entry could not be changed.')}
              onForget={id => void run(() => window.vyomara.forgetMemory(id), 'The diary entry could not be removed.')}
            />
          ) : memories === undefined && !error ? (
            <p className="history-message" role="status">Loading…</p>
          ) : memories && groups.length === 0 ? (
            <p className="history-message">
              {TWIN_NAME[twin]} remembers nothing yet. Say or type “yaad rakhna…” / “remember that…”, and it will be kept for future conversations.
            </p>
          ) : (
            groups.map(group => (
              <div key={group.key} className={group.vault ? 'memory-vault' : undefined}>
                <p className="history-review-title" title={group.hint}>{group.title}</p>
                <ul className="permission-list">{group.items.map(row)}</ul>
              </div>
            ))
          )}
        </div>
        {memories && memories.length > 0 && (
          <div className="history-clear memory-actions">
            {confirmToday ? (
              <>
                <span>Forget everything learned today?</span>
                <button className="history-danger" type="button" onClick={() => void forgetToday()} disabled={busy}>Forget today</button>
                <button className="file-operation-reject" type="button" onClick={() => setConfirmToday(false)}>Cancel</button>
              </>
            ) : (
              <>
                <button className="history-close" type="button" onClick={() => void exportAll()} disabled={busy} title="Save every memory of both twins to a new JSON file">
                  Export all
                </button>
                <button className="history-clear-button" type="button" onClick={() => setConfirmToday(true)} disabled={busy} title="Forget everything either twin learned today">
                  Forget today
                </button>
              </>
            )}
          </div>
        )}
        {notice && <p className="history-notice" role="status">{notice}</p>}
        {error && <p className="history-message history-error" role="alert">{error}</p>}
        <p className="planned-note">
          Memories stay on this Mac. Passwords and keys are never saved. You can open both twins’ vaults; the twins cannot read each other’s.
        </p>
      </div>
    </aside>
  );
}
