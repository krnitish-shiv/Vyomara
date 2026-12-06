/**
 * The mood line under the active twin (spec §5, §11 "see the mood and its
 * cause"): a few words and why, never numbers. It reloads when the twin
 * changes and after each request, since a finished task can move the mood.
 */
import { useEffect, useState } from 'react';
import type { PersonaId } from '../../../../core/persona.ts';
import type { DesktopMoodView } from '../../../../desktop/contracts.ts';
import './mood.css';

export function MoodLine({ twin, refreshKey }: { readonly twin: PersonaId; readonly refreshKey: unknown }) {
  const [mood, setMood] = useState<DesktopMoodView>();

  useEffect(() => {
    let current = true;
    window.vyomara.getMood(twin).then(loaded => { if (current) setMood(loaded); }).catch(() => { if (current) setMood(undefined); });
    return () => { current = false; };
  }, [twin, refreshKey]);

  if (!mood || mood.twin !== twin) return null;
  const full = mood.cause ? `Mood: ${mood.label} — ${mood.cause}` : `Mood: ${mood.label}`;
  return (
    <p className="mood-line" role="status" aria-live="polite" title={full}>
      <span className="mood-dot" aria-hidden="true" />
      <span className="mood-text">
        <span className="mood-label">{mood.label}</span>
        {mood.cause && <span className="mood-cause"> · {mood.cause}</span>}
      </span>
    </p>
  );
}
