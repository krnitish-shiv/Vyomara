/**
 * Banner for work an earlier run left unfinished (padaav 0 ledger): the owner
 * can continue it in its conversation or dismiss it. Grows into the
 * Bahi-khata drawer (docs/code-organisation.md §5.3).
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
    <div className="unfinished-tasks" role="region" aria-label="Unfinished work">
      {tasks.slice(0, SHOWN).map(task => (
        <div className="unfinished-task" key={task.id}>
          <span className="unfinished-text">
            Pichhla kaam adhoora reh gaya: <strong>{task.request.length > MAX_REQUEST_CHARS ? `${task.request.slice(0, MAX_REQUEST_CHARS)}…` : task.request}</strong>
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
    </div>
  );
}

/** The request sent when the owner continues an unfinished task. */
export function continuePrompt(task: DesktopUnfinishedTask): string {
  if (task.continueText) return task.continueText;
  return `Pichhla kaam beech mein ruk gaya tha. Jo ho chuka hai use dobara mat karo, wahi se aage badho: ${task.request}`;
}
