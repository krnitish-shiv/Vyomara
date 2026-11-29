import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import type { DesktopMemory } from '../../../../desktop/contracts.ts';

/**
 * What the assistant remembers across conversations. Each memory can be
 * removed, everything learned today can be forgotten (two clicks), and every
 * item of both twins can be exported to a new JSON file. Nothing here is a
 * secret (those are never saved).
 */
export function MemoriesPanel({
  headingRef,
  onClose,
  assistantName = 'Vyom',
}: {
  readonly assistantName?: string;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly onClose: () => void;
}) {
  const [memories, setMemories] = useState<readonly DesktopMemory[]>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [confirmToday, setConfirmToday] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    headingRef.current?.focus();
    window.vyomara.listMemories().then(setMemories).catch(cause => {
      setError(cause instanceof Error ? cause.message : 'Memories could not be loaded.');
    });
  }, []);

  async function forget(id: string): Promise<void> {
    setError(undefined);
    try {
      setMemories(await window.vyomara.forgetMemory(id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The memory could not be removed.');
    }
  }

  async function forgetToday(): Promise<void> {
    setError(undefined);
    setNotice(undefined);
    setBusy(true);
    try {
      const before = memories?.length ?? 0;
      const after = await window.vyomara.forgetMemoriesToday();
      setMemories(after);
      const count = Math.max(0, before - after.length);
      setNotice(count === 1 ? 'Forgot 1 memory from today.' : `Forgot ${count} memories from today.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Today’s memories could not be forgotten.');
    } finally {
      setConfirmToday(false);
      setBusy(false);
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

  const shared = memories?.filter(memory => memory.vault === undefined) ?? [];
  const general = shared.filter(memory => memory.project === undefined);
  const vaults = (['vyom', 'vyomara'] as const)
    .map(twin => ({ twin, items: memories?.filter(memory => memory.vault === twin) ?? [] }))
    .filter(vault => vault.items.length > 0);
  const byProject = new Map<string, DesktopMemory[]>();
  for (const memory of shared) {
    if (memory.project === undefined) continue;
    byProject.set(memory.project, [...(byProject.get(memory.project) ?? []), memory]);
  }
  const row = (memory: DesktopMemory) => (
    <li key={memory.id} className="permission-row memory-row">
      <span>
        {memory.text}
        {memory.keptFrom && memory.keptFrom.length > 0 && (
          <small className="memory-kept-from"> · kept from {memory.keptFrom.map(twin => (twin === 'vyom' ? 'Vyom' : 'Vyomara')).join(' and ')}</small>
        )}
      </span>
      <button className="history-delete" type="button" onClick={() => void forget(memory.id)} aria-label={`Forget: ${memory.text}`}>
        Forget
      </button>
    </li>
  );

  return (
    <aside id="memories-panel" className="activity-panel permissions-panel" aria-label="Memories">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">KEPT ACROSS CONVERSATIONS</p>
          <h2 ref={headingRef} tabIndex={-1}>Memories</h2>
        </div>
        <button className="history-close" type="button" onClick={onClose}>Close</button>
      </div>
      <div className="history-content" aria-live="polite">
        {memories === undefined && !error ? (
          <p className="history-message" role="status">Loading…</p>
        ) : memories && memories.length === 0 ? (
          <p className="history-message">
            Nothing yet. Say or type “yaad rakhna…” / “remember that…”, and {assistantName} will keep it for future conversations.
          </p>
        ) : (
          <>
            {general.length > 0 && (
              <>
                <p className="history-review-title">About you</p>
                <ul className="permission-list">{general.map(row)}</ul>
              </>
            )}
            {vaults.map(vault => (
              <div key={vault.twin} className="memory-vault">
                <p className="history-review-title">{vault.twin === 'vyom' ? 'Vyom' : 'Vyomara'}’s private vault</p>
                <ul className="permission-list">{vault.items.map(row)}</ul>
              </div>
            ))}
            {[...byProject.entries()].map(([project, items]) => (
              <div key={project}>
                <p className="history-review-title" title={project}>{project.split('/').at(-1) ?? project}</p>
                <ul className="permission-list">{items.map(row)}</ul>
              </div>
            ))}
          </>
        )}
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
        <p className="planned-note">Memories stay on this Mac. Passwords and keys are never saved. You can open both twins’ vaults; the twins cannot read each other’s.</p>
      </div>
    </aside>
  );
}
