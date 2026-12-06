import type { ReactNode } from 'react';
import type { PersonaId } from '../../../../core/persona.ts';
import { PERSONAS } from '../../../../core/persona.ts';
import { ACTIVITY_LABEL, type TwinActivity } from './stage-state.ts';
import './twin-stage.css';

const TWINS: readonly PersonaId[] = ['vyom', 'vyomara'];

/**
 * The twin stage (code-organisation §5.3): both twins side by side, Vyom blue
 * and Vyomara violet. The lit twin is the one answering (or just called by
 * name: door feedback before any reply); the other is dimmed and idle. Each
 * shows what it is doing and an AI badge; while the lit twin speaks, its
 * caption shows under the stage, otherwise its mood line (padaav 2). Clicking
 * a twin makes it active.
 */
export function TwinStage({
  lit,
  activity,
  caption,
  disabled,
  onChoose,
  mood,
}: {
  readonly lit: PersonaId;
  readonly activity: TwinActivity;
  /** What the lit twin is saying, while it speaks. */
  readonly caption?: string;
  readonly disabled: boolean;
  readonly onChoose: (twin: PersonaId) => void;
  /** The active twin's mood line (features/mood), under the stage. */
  readonly mood?: ReactNode;
}) {
  return (
    <section className="twin-stage" aria-label="Twins">
      <div className="twin-stage-row">
        {TWINS.map(twin => {
          const isLit = twin === lit;
          const state: TwinActivity = isLit ? activity : 'idle';
          const name = PERSONAS[twin].name;
          return (
            <button
              key={twin}
              type="button"
              className={`twin-card twin-card-${twin}${isLit ? ' twin-card-lit' : ''} twin-card-${state}`}
              aria-pressed={isLit}
              aria-label={`${name}, AI twin: ${ACTIVITY_LABEL[state]}${isLit ? ' (answering)' : ''}`}
              title={isLit ? `${name} is answering` : `Talk to ${name}`}
              disabled={disabled && !isLit}
              onClick={() => onChoose(twin)}
            >
              <span className="twin-avatar" aria-hidden="true">
                <span className="twin-avatar-ring" />
                <span className="twin-avatar-face">{name.slice(0, 1)}</span>
              </span>
              <span className="twin-meta">
                <span className="twin-name">
                  {name} <span className="twin-ai-badge">AI</span>
                </span>
                <span className="twin-state">{ACTIVITY_LABEL[state]}</span>
              </span>
            </button>
          );
        })}
      </div>
      {activity === 'speaking' && caption ? null : mood}
      {activity === 'speaking' && caption && (
        <p className={`twin-caption twin-caption-${lit}`} aria-hidden="true">{caption}</p>
      )}
    </section>
  );
}
