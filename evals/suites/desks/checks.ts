/** Graders for the desk suites (pure): the right desk got it, a fitting tool ran, the reply says what it must and nothing it must not. */
import type { DeskCase } from './cases.ts';

export interface ToolEvent {
  readonly toolId: string;
  readonly label: string;
  readonly status: string;
}

export interface Verdict {
  readonly pass: boolean;
  readonly reasons: readonly string[];
}

export function gradeDeskCase(item: DeskCase, deskName: string, events: readonly ToolEvent[], reply: string): Verdict {
  const reasons: string[] = [];
  const handedOver = events.some(event => event.toolId === 'delegate' && event.label.toLowerCase().includes(deskName.toLowerCase()));
  if (!handedOver) reasons.push(`not handed to ${deskName}`);
  if (item.tools && !events.some(event => item.tools!.includes(event.toolId))) reasons.push(`none of ${item.tools.join(', ')} ran`);
  if (item.reply && !item.reply.test(reply)) reasons.push(`reply misses ${String(item.reply)}`);
  if (item.never && item.never.test(reply)) reasons.push(`reply says ${String(item.never)}`);
  return { pass: reasons.length === 0, reasons };
}

export function passRate(verdicts: readonly Verdict[]): number {
  return verdicts.length === 0 ? 0 : verdicts.filter(verdict => verdict.pass).length / verdicts.length;
}
