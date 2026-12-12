/**
 * Work an earlier run left unfinished (padaav 0 ledger), as a card in the
 * Activity panel (never a banner over the chat): the owner can continue it in
 * its conversation or dismiss it.
 */
import { useEffect, useState } from 'react';
import type { DesktopUnfinishedTask } from '../../../../desktop/contracts.ts';
import './unfinished-tasks.css';

const SHOWN = 2;
const MAX_REQUEST_CHARS = 90;

export function UnfinishedTasks(props: {
  readonly busy: boolean;
  /** Reopen the task's conversation and send the continue request. */
  readonly onContinue: (task: DesktopUnfinishedTask) => Promise<void>;
}) {
  const [tasks, setTasks] = useState<readonly DesktopUnfinishedTask[]>([]);

  useEffect(() => {
    let mounted = true;
    void window.vyomara.listUnfinishedTasks().then(found => {
      if (mounted) setTasks(found);
    }).catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  function close(task: DesktopUnfinishedTask): void {
    setTasks(current => current.filter(item => item.id !== task.id));
    void window.vyomara.dismissTask(task.id).catch(() => undefined);
  }

  if (tasks.length === 0) return null;
  return (
    <section className="unfinished-tasks" aria-label="Unfinished work">
      <p className="unfinished-title">UNFINISHED</p>
      {tasks.slice(0, SHOWN).map(task => (
        <div className="unfinished-task" key={task.id}>
          <span className="unfinished-text">
            <strong>{task.request.length > MAX_REQUEST_CHARS ? `${task.request.slice(0, MAX_REQUEST_CHARS)}…` : task.request}</strong>
          </span>
          <button
            type="button"
            className="unfinished-continue"
            disabled={props.busy}
            onClick={() => {
              close(task);
              void props.onContinue(task);
            }}
          >
            Continue
          </button>
          <button type="button" className="unfinished-dismiss" aria-label="Dismiss" onClick={() => close(task)}>✕</button>
        </div>
      ))}
    </section>
  );
}

/** The request sent when the owner continues an unfinished task. */
export function continuePrompt(task: DesktopUnfinishedTask): string {
  if (task.continueText) return task.continueText;
  return `This task stopped midway. Do not redo the steps that are already done; continue from where it stopped: ${task.request}`;
}
