/** Printing the agent's plan and tool activity. */
import type { ToolActivity } from '../agent/index.ts';
import type { PlanStep } from '../tools/agent/plan.ts';
import { bold, cyan, dim, green, red } from './terminal.ts';

export function printPlan(steps: readonly PlanStep[]): void {
  process.stderr.write(`${bold('Plan')}\n`);
  for (const step of steps) {
    const mark = step.status === 'done' ? green('✓') : step.status === 'in_progress' ? cyan('▸') : dim('○');
    process.stderr.write(`  ${mark} ${step.status === 'done' ? dim(step.text) : step.text}\n`);
  }
}

export function printActivity(activity: ToolActivity): void {
  if (activity.toolId === 'update_plan') return;
  if (activity.status === 'running') {
    process.stderr.write(`${dim('•')} ${activity.label}\n`);
  } else if (activity.status === 'failed' && activity.detail) {
    process.stderr.write(`  ${red('✗')} ${dim(activity.detail)}\n`);
  }
}
