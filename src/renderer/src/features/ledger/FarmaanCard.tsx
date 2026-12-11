import { useEffect, useState } from 'react';
import type { DesktopToolActivity } from '../../../../desktop/contracts.ts';
import { activityIcon } from '../activity/activity.ts';
import { budgetUsed, summarize, type DeskLine } from './bahi-khata.ts';

export interface Farmaan {
  readonly text: string;
  readonly startedAt: number;
  /** Set when the task ended. */
  readonly endedAt?: number;
}

/**
 * The current task at the top of Activity (code-organisation §5.3):
 * what was asked, budget used (tool calls and time against the task budget),
 * which desks are working, their help requests, and the verifier.
 */
export function FarmaanCard({
  farmaan,
  activities,
  budget,
  onStop,
}: {
  readonly farmaan: Farmaan;
  readonly activities: readonly DesktopToolActivity[];
  readonly budget?: { readonly toolCalls: number; readonly wallSeconds: number };
  /** Shown while the task runs. */
  readonly onStop?: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (farmaan.endedAt !== undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [farmaan.endedAt]);

  const summary = summarize(activities);
  const elapsed = ((farmaan.endedAt ?? now) - farmaan.startedAt) / 1_000;
  const used = budget ? budgetUsed(summary.toolCalls, elapsed, budget) : undefined;
  const list = (title: string, lines: readonly DeskLine[]) => lines.length > 0 && (
    <div className="farmaan-group">
      <p className="farmaan-group-title">{title}</p>
      <ul>
        {lines.map(line => (
          <li key={line.id} className={`tool-activity tool-activity-${line.status}`}>
            <span className="activity-check" aria-hidden="true">{activityIcon(line.status)}</span>
            <span>{line.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <section className="farmaan-card" aria-label="Current task">
      <p className="farmaan-kicker">{farmaan.endedAt === undefined ? 'TASK · RUNNING' : 'TASK · DONE'}</p>
      <p className="farmaan-text">{farmaan.text}</p>
      {used && (
        <div className="farmaan-budget">
          <div className="farmaan-meter" role="meter" aria-label="Budget used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={used.percent}>
            <span className={used.percent > 85 ? 'farmaan-meter-high' : ''} style={{ width: `${used.percent}%` }} />
          </div>
          <small>{used.text}</small>
        </div>
      )}
      {list('Desks', summary.desks)}
      {list('Help between desks', summary.help)}
      {list('Checks', summary.checks)}
      {farmaan.endedAt === undefined && onStop && <button className="activity-cancel" type="button" onClick={onStop}>Stop task</button>}
    </section>
  );
}
