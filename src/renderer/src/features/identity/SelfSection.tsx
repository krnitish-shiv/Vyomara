/**
 * The evolving self in the Pehchaan panel (spec §3.2): the short note the
 * twin reads every turn about how they have grown, the owner's edit, and the
 * changelog (who changed it, what, when) with Revert on each entry.
 */
import { useEffect, useState } from 'react';
import type { PersonaId } from '../../../../core/persona.ts';
import type { DesktopSelfChange, DesktopSelfView } from '../../../../desktop/contracts.ts';

const BY_LABEL: Readonly<Record<DesktopSelfChange['by'], string>> = {
  owner: 'You',
  reflection: 'Nightly reflection',
  revert: 'You (revert)',
};

/** Electron prefixes errors from the main process; the owner needs only the reason. */
function reason(cause: unknown, fallback: string): string {
  const text = cause instanceof Error ? cause.message : '';
  return text.replace(/^Error invoking remote method '[^']+': (?:Error: )?/u, '') || fallback;
}

function when(at: string): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? at : date.toLocaleString();
}

export function SelfSection({ twin, name }: { readonly twin: PersonaId; readonly name: string }) {
  const [view, setView] = useState<DesktopSelfView>();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();

  useEffect(() => {
    let current = true;
    setView(undefined);
    setError(undefined);
    setNotice(undefined);
    window.vyomara.getSelf(twin).then(loaded => {
      if (!current) return;
      setView(loaded);
      setDraft(loaded.text);
    }).catch(cause => { if (current) setError(reason(cause, 'The self note could not be loaded.')); });
    return () => { current = false; };
  }, [twin]);

  async function run(action: () => Promise<DesktopSelfView>, done: string, fallback: string): Promise<void> {
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const next = await action();
      setView(next);
      setDraft(next.text);
      setNotice(done);
    } catch (cause) {
      setError(reason(cause, fallback));
    } finally {
      setBusy(false);
    }
  }

  const dirty = view !== undefined && draft.trim() !== view.text.trim();
  return (
    <section className="identity-self" aria-label={`${name}’s evolving self`}>
      <p className="history-review-title">Evolving self: how {name} has been growing</p>
      {!view && !error && <p className="history-message" role="status">Loading…</p>}
      {view && (
        <form className="identity-form" onSubmit={event => { event.preventDefault(); void run(() => window.vyomara.saveSelf(twin, draft), `Saved. ${name} reads this from the next message.`, 'The self note could not be saved.'); }}>
          <label className="identity-field">
            <span>Self note {view.isDefault ? '(default)' : ''}</span>
            <textarea
              className="identity-self-text"
              rows={5}
              value={draft}
              maxLength={view.maxChars}
              onChange={event => { setNotice(undefined); setDraft(event.target.value); }}
              disabled={busy}
              spellCheck={false}
              aria-describedby="identity-self-hint"
            />
            <small id="identity-self-hint">
              {draft.length}/{view.maxChars} characters. Roman Hindi or English. Every change is logged below and can be reverted.
            </small>
          </label>
          <div className="identity-actions">
            <button className="model-use" type="submit" disabled={busy || !dirty}>Save self note</button>
          </div>
        </form>
      )}
      {notice && <p className="history-notice" role="status">{notice}</p>}
      {error && <p className="history-message history-error" role="alert">{error}</p>}
      {view && (
        <>
          <p className="history-review-title">Changelog</p>
          {view.changes.length === 0
            ? <p className="history-message identity-changelog-empty">No changes yet. The self note changes only when you edit it{' '}
              (or, if switched on, after a nightly reflection, at most once a week).</p>
            : (
              <ol className="identity-changelog" aria-label={`${name}’s self changelog`}>
                {view.changes.map(change => (
                  <li key={change.id} className="identity-change">
                    <div className="identity-change-head">
                      <strong>{BY_LABEL[change.by]}</strong>
                      <time dateTime={change.at}>{when(change.at)}</time>
                    </div>
                    <p className="identity-change-summary">{change.summary}</p>
                    <details>
                      <summary>Before and after</summary>
                      <p className="identity-change-text"><em>Before:</em> {change.before}</p>
                      <p className="identity-change-text"><em>After:</em> {change.after}</p>
                    </details>
                    {change.reverted
                      ? <span className="identity-change-reverted">Reverted</span>
                      : (
                        <button
                          className="history-action"
                          type="button"
                          disabled={busy}
                          onClick={() => void run(() => window.vyomara.revertSelf(twin, change.id), 'Reverted. The earlier note is back.', 'The change could not be reverted.')}
                        >
                          Revert
                        </button>
                      )}
                  </li>
                ))}
              </ol>
            )}
        </>
      )}
    </section>
  );
}
