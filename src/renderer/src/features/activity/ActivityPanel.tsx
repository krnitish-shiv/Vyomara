/**
 * The Activity drawer (docs/code-organisation.md §5.3): the current task with
 * its budget, desks, help requests and Stop; work an earlier run left
 * unfinished (Continue or dismiss); the tasks waiting in line (with
 * cancel); the plan; each tool step as it runs; voice status only when it
 * needs attention; and request traces, folded away.
 */
import type { RefObject } from 'react';
import type { DesktopPlan, DesktopSpeechSetupStatus, DesktopToolActivity, DesktopUnfinishedTask } from '../../../../desktop/contracts.ts';
import { activityIcon } from './activity.ts';
import { TraceViewer } from '../trace/TraceViewer.tsx';
import { FarmaanCard, type Farmaan } from '../ledger/FarmaanCard.tsx';
import { FarmaanLineCard } from '../ledger/FarmaanLineCard.tsx';
import { UnfinishedTasks } from '../ledger/UnfinishedTasks.tsx';
import '../ledger/unfinished-tasks.css';

export function ActivityPanel(props: {
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly onClose: () => void;
  readonly running: boolean;
  readonly assistantName: string;
  readonly plan: DesktopPlan['steps'];
  readonly toolActivities: readonly DesktopToolActivity[];
  readonly taskState: string;
  readonly taskDetail: string;
  readonly requestPending: boolean;
  readonly onCancel: () => void;
  /** Reopen an unfinished task's conversation and continue it. */
  readonly onContinueTask: (task: DesktopUnfinishedTask) => Promise<void>;
  /** The request in flight or the last one, for the farmaan card. */
  readonly farmaan?: Farmaan;
  /** The task budget (spec §7.3). */
  readonly budget?: { readonly toolCalls: number; readonly wallSeconds: number };
  readonly voice: {
    readonly starting: boolean;
    readonly listening: boolean;
    readonly setup: DesktopSpeechSetupStatus | undefined;
    readonly transcript: string;
  };
}) {
  const { plan, toolActivities, voice } = props;
  return (
    <>
      <button className="activity-backdrop" type="button" aria-label="Close Activity" tabIndex={-1} onClick={props.onClose} />
      <aside className="activity-panel" aria-label="Activity" onKeyDown={event => { if (event.key === 'Escape') props.onClose(); }}>
        <div className="panel-heading">
          <div>
            <p className="eyebrow">TASKS AND STEPS</p>
            <h2 ref={props.headingRef} tabIndex={-1}>Activity</h2>
          </div>
          <span className={`activity-state${props.running ? ' activity-running' : ''}`}>
            {props.running ? 'Working' : 'Ready'}
          </span>
          <button className="activity-drawer-close" type="button" aria-label="Close Activity" onClick={props.onClose}>×</button>
        </div>
        {props.farmaan ? (
          <FarmaanCard
            farmaan={props.farmaan}
            activities={toolActivities}
            {...(props.budget ? { budget: props.budget } : {})}
            {...(props.requestPending ? { onStop: props.onCancel } : {})}
          />
        ) : (
          <section className="tool-execution-card" aria-label="Current task status">
            <p className="tool-execution-state">{props.taskState}</p>
            <p className="tool-execution-detail">{props.taskDetail}</p>
            {props.requestPending && <button className="activity-cancel" type="button" onClick={props.onCancel}>Stop task</button>}
          </section>
        )}
        <UnfinishedTasks busy={props.requestPending} onContinue={props.onContinueTask} />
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
        <section className="activity-content" aria-label="Steps" aria-live="polite">
          <h3 className="activity-section-title">Steps</h3>
          {toolActivities.length === 0 ? (
            <p className="activity-empty-line">{props.farmaan ? (props.farmaan.endedAt === undefined ? 'Thinking… steps appear here as tools run.' : 'No tools were needed for this task.') : `Every step ${props.assistantName} takes appears here while it works.`}</p>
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
            </ol>
          )}
        </section>
        {(voice.starting || voice.listening || !voice.setup?.modelReady) && (
          <div className="voice-status-card" aria-label="Voice status">
            <span aria-hidden="true">♩</span>
            <div>
              <strong>{voice.starting ? 'Starting local voice' : voice.listening ? `In conversation with ${props.assistantName}` : 'Voice is not set up yet'}</strong>
              <small>{voice.listening ? 'Microphone on · tap the orb or say “bas” to end' : voice.setup?.runtimeAvailable === false ? 'Install whisper.cpp to enable local recognition' : 'Press the orb to download the local voice model'}</small>
              {voice.transcript && <small className="voice-live-transcript" aria-live="polite">Heard: {voice.transcript}</small>}
            </div>
          </div>
        )}
        <details className="activity-traces">
          <summary>Traces <small>timings of each request</small></summary>
          <TraceViewer running={props.running} />
        </details>
      </aside>
    </>
  );
}
