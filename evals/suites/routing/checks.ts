/**
 * Pure graders for the routing eval (no model, no I/O), so `pnpm check` runs
 * the rule parts (door addressee, talker routing) on every case, and
 * `run.ts` grades real-model runs from their traces (spec §13).
 */
import { decideTwin } from '../../../src/empire/door/index.ts';
import { isSmallTalk } from '../../../src/agent/index.ts';
import { routesToTalker } from '../../../src/engines/talker.ts';
import type { RoutePath, RoutingCase } from './cases.ts';

export interface Verdict {
  readonly id: string;
  readonly pass: boolean;
  readonly failures: readonly string[];
}

/** What a run did, read from its trace. */
export interface ObservedRoute {
  readonly twin: string;
  readonly path: string;
  /** Desks the twin delegated to, in order. */
  readonly desks: readonly string[];
}

/** The rule-only route: the path the talker router picks when the talker is on. */
export function rulePath(prompt: string): RoutePath {
  return routesToTalker({ prompt, smallTalk: isSmallTalk(prompt), hasImages: false, planOnly: false }) ? 'talker' : 'worker';
}

/** Door and talker routing by rule (deterministic: every case must pass). */
export function gradeRules(routingCase: RoutingCase): Verdict {
  const failures: string[] = [];
  const twin = decideTwin(routingCase.prompt, routingCase.active).twin;
  if (twin !== routingCase.twin) failures.push(`door chose ${twin}, expected ${routingCase.twin}`);
  const path = rulePath(routingCase.prompt);
  if (path !== routingCase.path) failures.push(`route ${path}, expected ${routingCase.path}`);
  return { id: routingCase.id, pass: failures.length === 0, failures };
}

/** A real run: the twin who answered, the path taken, and the desk choice when labelled. */
export function gradeRun(routingCase: RoutingCase, observed: ObservedRoute): Verdict {
  const failures: string[] = [];
  if (observed.twin !== routingCase.twin) failures.push(`answered by ${observed.twin}, expected ${routingCase.twin}`);
  if (observed.path !== routingCase.path) failures.push(`path ${observed.path}, expected ${routingCase.path}`);
  if (routingCase.desk === 'none' && observed.desks.length > 0) {
    failures.push(`delegated to ${observed.desks.join(', ')}, expected no desk`);
  } else if (routingCase.desk !== undefined && routingCase.desk !== 'none' && !observed.desks.includes(routingCase.desk)) {
    failures.push(`desk ${observed.desks.join(', ') || 'none'}, expected ${routingCase.desk}`);
  }
  return { id: routingCase.id, pass: failures.length === 0, failures };
}

/** Reads the route from a stored trace: its twin and route, and every desk span's desk. */
export function observedFromTrace(trace: {
  readonly trace: { readonly twin: string; readonly route: string };
  readonly spans: readonly { readonly kind: string; readonly attrs: Readonly<Record<string, unknown>> }[];
}): ObservedRoute {
  return {
    twin: trace.trace.twin,
    path: trace.trace.route,
    desks: trace.spans.filter(span => span.kind === 'desk' && typeof span.attrs.desk === 'string').map(span => String(span.attrs.desk)),
  };
}

export function passRate(verdicts: readonly Verdict[]): number {
  return verdicts.length === 0 ? 0 : verdicts.filter(verdict => verdict.pass).length / verdicts.length;
}
