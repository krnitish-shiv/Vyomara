/**
 * The Bahi-khata drawer (docs/code-organisation.md §5.3; was "Tasks &
 * Activity"): the current farmaan with its budget, desks and help requests,
 * the farmaans waiting in line (with cancel), the agent's plan, each tool step as it runs, the current task with Stop,
 * traces, and local-first and voice status.
 */
import type { RefObject } from 'react';
import type { DesktopPlan, DesktopSpeechSetupStatus, DesktopToolActivity } from '../../../../desktop/contracts.ts';
import { activityIcon } from './activity.ts';
import { TraceViewer } from '../trace/TraceViewer.tsx';
import { FarmaanCard, type Farmaan } from '../ledger/FarmaanCard.tsx';
import { FarmaanLineCard } from '../ledger/FarmaanLineCard.tsx';
import '../ledger/unfinished-tasks.css';

export function ActivityPanel(props: {
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly onClose: () => void;
  readonly running: boolean;
  readonly assistantName: string;
  readonly plan: DesktopPlan['steps'];
  /** Recent free-text activity lines. */
  readonly activity: readonly string[];
  readonly toolActivities: readonly DesktopToolActivity[];
  readonly taskState: string;
  readonly taskDetail: string;
  readonly requestPending: boolean;
  readonly onCancel: () => void;
  /** The request in flight or the last one, for the farmaan card. */
  readonly farmaan?: Farmaan;
  /** The task budget (spec §7.3). */
  readonly budget?: { readonly toolCalls: number; readonly wallSeconds: number };
  /** The model runs on this Mac (Ollama), not a placeholder. */
  readonly localModel: boolean;
  readonly voice: {
    readonly starting: boolean;
    readonly listening: boolean;
    readonly setup: DesktopSpeechSetupStatus | undefined;
    readonly transcript: string;
  };
}) {
  const { plan, activity, toolActivities, voice } = props;
  return (
    <>
      <button className="activity-backdrop" type="button" aria-label="Close Bahi-khata" tabIndex={-1} onClick={props.onClose} />
      <aside className="activity-panel" aria-label="Bahi-khata" onKeyDown={event => { if (event.key === 'Escape') props.onClose(); }}>
        <div className="panel-heading">
          <div>
            <p className="eyebrow">FARMAAN AUR HISAAB</p>
            <h2 ref={props.headingRef} tabIndex={-1}>Bahi-khata</h2>
          </div>
          <span className={`activity-state${props.running ? ' activity-running' : ''}`}>
            {props.running ? 'Working' : 'Ready'}
          </span>
          <button className="activity-drawer-close" type="button" aria-label="Close Bahi-khata" onClick={props.onClose}>×</button>
        </div>
        {props.farmaan && <FarmaanCard farmaan={props.farmaan} activities={toolActivities} {...(props.budget ? { budget: props.budget } : {})} />}
        <FarmaanLineCard />
        {plan.length > 0 && (
          <section className="plan-card" aria-label={`${props.assistantName}’s plan`}>
            <h3>Plan · {plan.filter(step => step.status === 'done').length}/{plan.length}</h3>
            <ol className="plan-list">
              {plan.map((step, index) => (
                <li key={`${index}-${step.text}`} className={`plan-step plan-step-${step.status}`}>
                  <span aria-hidden="true">{step.status === 'done' ? '✓' : step.status === 'in_progress' ? '▸' : '○'}</span>
                  <span>{step.text}<span className="visually-hidden"> ({step.status.replace('_', ' ')})</span></span>
                </li>
              ))}
            </ol>
          </section>
        )}
        <div className="activity-content" aria-live="polite">
          {activity.length === 0 && toolActivities.length === 0 ? (
            <div className="activity-empty">
              <span aria-hidden="true">◷</span>
              <p>Every step {props.assistantName} takes appears here while it works.</p>
            </div>
          ) : (
            <ol className="activity-list">
              {toolActivities.map(item => (
                <li key={item.id} className={`tool-activity tool-activity-${item.status}`}>
                  <span className="activity-check" aria-hidden="true">{activityIcon(item.status)}</span>
                  <span>
                    {item.label}
                    {item.detail && item.status !== 'done' && <small>{item.detail}</small>}
                  </span>
                </li>
              ))}
              {activity.slice(-4).map((item, index) => (
                <li key={`${index}-${item}`}>
                  <span className="activity-check" aria-hidden="true">·</span>
                  <span>{item}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <section className="tool-execution-card" aria-label="Current task status">
          <div className="tool-execution-heading">
            <span aria-hidden="true">▣</span>
            <h3>Current Task</h3>
          </div>
          <p className="tool-execution-state">{props.taskState}</p>
          <p className="tool-execution-detail">{props.taskDetail}</p>
          {props.requestPending && <button className="activity-cancel" type="button" onClick={props.onCancel}>Stop task</button>}
        </section>
        <TraceViewer running={props.running} />
        <div className="privacy-card">
          <span className="privacy-icon" aria-hidden="true">⌂</span>
          <div>
            <h3>Local-first</h3>
            <p>{props.localModel
                ? 'Ollama is configured on this device. Requests stay on this Mac.'
              : 'No cloud provider is used by this placeholder.'}</p>
          </div>
        </div>
        <div className="voice-status-card" aria-label="Voice status">
          <span aria-hidden="true">♩</span>
          <div>
            <strong>{voice.starting ? 'Starting local voice' : voice.listening ? `In conversation with ${props.assistantName}` : voice.setup?.modelReady ? 'Offline voice ready' : 'Voice setup required'}</strong>
            <small>{voice.listening ? 'Microphone on · tap the orb or say “bas” to end' : voice.setup?.runtimeAvailable === false ? 'Install whisper.cpp to enable local recognition' : voice.setup?.modelReady ? 'Local multilingual model · on-device audio' : 'Select the voice orb to download the local model'}</small>
            {voice.transcript && <small className="voice-live-transcript" aria-live="polite">Heard: {voice.transcript}</small>}
          </div>
        </div>
        <p className="planned-note">Speech recognition stays on this Mac.</p>
      </aside>
    </>
  );
}
