import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import type { DesktopCloudHelper, DesktopPermissions } from '../../../../desktop/contracts.ts';

/** One-click grants for the apps people use most with Vyom. */
const QUICK_GRANTS: readonly { readonly id: string; readonly label: string }[] = [
  { id: 'app:Visual Studio Code', label: 'Open Visual Studio Code' },
  { id: 'app:Google Chrome', label: 'Open Google Chrome' },
  { id: 'browser:Google Chrome', label: 'Open web pages in Google Chrome' },
  { id: 'browser:default browser', label: 'Open web pages in your default browser' },
  { id: 'app:Finder', label: 'Open Finder' },
  { id: 'app:Terminal', label: 'Open Terminal' },
];

/**
 * Standing permissions: actions the user allowed once so Vyom does not ask
 * again. File changes and deletions are never covered.
 */
export function PermissionsPanel({
  headingRef,
  onClose,
  assistantName = 'Vyom',
}: {
  /** The selected assistant's name (Vyom or Vyomara). */
  readonly assistantName?: string;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly onClose: () => void;
}) {
  const [state, setState] = useState<DesktopPermissions>();
  const [error, setError] = useState<string>();
  const [pattern, setPattern] = useState('');
  const [folder, setFolder] = useState('');
  const [cloud, setCloud] = useState<DesktopCloudHelper>();

  useEffect(() => {
    headingRef.current?.focus();
    window.vyomara.listPermissions().then(setState).catch(cause => {
      setError(cause instanceof Error ? cause.message : 'Permissions could not be loaded.');
    });
    // Fails quietly: the switch simply stays unavailable.
    window.vyomara.getCloudHelper().then(setCloud).catch(() => undefined);
  }, []);

  async function change(action: () => Promise<DesktopPermissions>): Promise<void> {
    setError(undefined);
    try {
      setState(await action());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The permission could not be changed.');
    }
  }

  async function switchCloud(enabled: boolean): Promise<void> {
    setError(undefined);
    try {
      setCloud(await window.vyomara.setCloudHelper(enabled));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The cloud helper could not be changed.');
    }
  }

  const granted = new Set(state?.grants.map(grant => grant.id));
  const quick = QUICK_GRANTS.filter(grant => !granted.has(grant.id));

  return (
    <aside id="permissions-panel" className="activity-panel permissions-panel" aria-label="Permissions">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">ALLOW ONCE, NOT EVERY TIME</p>
          <h2 ref={headingRef} tabIndex={-1}>Permissions</h2>
        </div>
        <button className="history-close" type="button" onClick={onClose}>Close</button>
      </div>
      <div className="history-content" aria-live="polite">
        <label className="full-control-row">
          <span className="full-control-text">
            <strong>Full control</strong>
            <small>
              {state?.fullControl
                ? `${assistantName} searches, opens, runs commands, and edits files without asking. Still asks before deleting files, dangerous commands (sudo, rm -rf, force-push, disk erase), or running one of your Shortcuts.`
                : `${assistantName} asks before each action.`}
            </small>
          </span>
          <input
            className="pip-toggle-input"
            type="checkbox"
            role="switch"
            checked={state?.fullControl ?? false}
            disabled={state === undefined}
            onChange={event => void change(() => window.vyomara.setFullControl(event.currentTarget.checked))}
          />
          <span className="pip-toggle-switch" aria-hidden="true" />
        </label>
        <label className="full-control-row cloud-helper-row">
          <span className="full-control-text">
            <strong>Cloud helper</strong>
            <small>
              Badal (cloud helper): hard, non-private tasks may go to a free cloud model (Coarena). Memory, secrets and files never leave this Mac. Needs COARENA_API_KEY.
            </small>
            <small className="cloud-helper-status">
              {cloud === undefined
                ? 'Checking…'
                : cloud.keyPresent ? 'Key: found.' : 'Key: not set. Add COARENA_API_KEY and restart Vyomara.'}
              {cloud?.enabled && cloud.leftUsdToday !== undefined ? ` Today left: $${cloud.leftUsdToday.toFixed(2)}` : ''}
            </small>
          </span>
          <input
            className="pip-toggle-input"
            type="checkbox"
            role="switch"
            aria-label="Cloud helper"
            checked={cloud?.enabled ?? false}
            disabled={cloud === undefined}
            onChange={event => void switchCloud(event.currentTarget.checked)}
          />
          <span className="pip-toggle-switch" aria-hidden="true" />
        </label>
        <p className="history-review-title">{assistantName} does these without asking</p>
        {state === undefined && !error ? (
          <p className="history-message" role="status">Loading…</p>
        ) : state && state.grants.length === 0 ? (
          <p className="history-message">Nothing yet. Allow something below, or choose “Always allow” on an approval card.</p>
        ) : (
          <ul className="permission-list">
            {state?.grants.map(grant => (
              <li key={grant.id} className="permission-row">
                <span>✓ {grant.label}</span>
                <button className="history-delete" type="button" onClick={() => void change(() => window.vyomara.revokePermission(grant.id))}>
                  Revoke
                </button>
              </li>
            ))}
          </ul>
        )}

        {quick.length > 0 && (
          <>
            <p className="history-review-title">Quick allow</p>
            <ul className="permission-list">
              {quick.map(grant => (
                <li key={grant.id} className="permission-row">
                  <span>{grant.label}</span>
                  <button className="history-action" type="button" onClick={() => void change(() => window.vyomara.grantPermission(grant.id))}>
                    Allow
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="history-review-title">Allow a command</p>
        <form
          className="permission-command-form"
          onSubmit={event => {
            event.preventDefault();
            void change(() => window.vyomara.grantPermission(`command:${folder.trim()}\t${pattern.trim()}`)).then(() => setPattern(''));
          }}
        >
          <input value={pattern} onChange={event => setPattern(event.target.value)} placeholder="pnpm test*" aria-label="Command, or a prefix ending in *" maxLength={300} />
          <input value={folder} onChange={event => setFolder(event.target.value)} placeholder="/Users/you/Projects/app" aria-label="Project folder (absolute path)" maxLength={4000} />
          <button className="history-action" type="submit" disabled={!pattern.trim() || !folder.trim().startsWith('/')}>Allow</button>
          <small>End with * to allow anything that starts the same way, like <code>pnpm test*</code>. Chained commands (&amp;&amp;, ;, |) always ask.</small>
        </form>
        {error && <p className="history-message history-error" role="alert">{error}</p>}
      </div>
      <p className="history-privacy">
        {state?.fullControl
          ? 'Always reviewed: deletions, dangerous commands, and Shortcuts runs. Edits can be undone with “undo karo”.'
          : 'Always reviewed: file edits, new files, and deletions. Shell commands can be allowed per folder from their card, until Vyomara quits.'}
        Every action still appears in the step list and under “Verified actions”.
      </p>
    </aside>
  );
}
