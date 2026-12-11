/**
 * Hunar in Yaad-khana (ADR-0040): the skills the owner taught the twins and
 * desks ("ek baar sikhao, hamesha kare"), with their steps and a delete
 * button. Teaching happens in chat ("office mode sikh lo: …"), approved there.
 */
import { useEffect, useState } from 'react';
import type { DesktopTaughtSkill } from '../../../../desktop/contracts.ts';

export function TaughtSkillsView() {
  const [skills, setSkills] = useState<readonly DesktopTaughtSkill[]>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    window.vyomara.listTaughtSkills().then(setSkills).catch(cause => {
      setError(cause instanceof Error ? cause.message : 'Skills could not be loaded.');
    });
  }, []);

  async function remove(skill: DesktopTaughtSkill): Promise<void> {
    setBusy(true);
    setError(undefined);
    try {
      setSkills(await window.vyomara.deleteTaughtSkill(skill.owner, skill.name));
    } catch {
      setError('The skill could not be deleted.');
    } finally {
      setBusy(false);
    }
  }

  if (skills === undefined && !error) return <p className="history-message" role="status">Loading…</p>;
  return (
    <>
      {skills && skills.length === 0 ? (
        <p className="history-message">
          No skills yet. Teach one in chat, e.g. “office mode sikh lo: VS Code kholo, Slack kholo, focus music chalao”. You approve every skill before it is saved.
        </p>
      ) : (
        <ul className="permission-list">
          {(skills ?? []).map(skill => (
            <li key={`${skill.owner}/${skill.name}`} className="permission-row memory-row">
              <div className="memory-body">
                <span className="memory-text"><strong>{skill.name}</strong> · {skill.when}</span>
                <ol className="skill-steps">
                  {skill.steps.map((step, index) => <li key={index}>{step}</li>)}
                </ol>
                <span className="memory-provenance">For {skill.ownerLabel}</span>
              </div>
              <div className="memory-row-actions">
                <button className="history-delete" type="button" disabled={busy} onClick={() => void remove(skill)} aria-label={`Delete skill: ${skill.name}`}>
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="history-message history-error" role="alert">{error}</p>}
    </>
  );
}
