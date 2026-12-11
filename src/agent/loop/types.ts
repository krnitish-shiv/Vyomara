/** Agent errors, tool activity events and run options. */
import type { AgentEnvironment } from '../prompt/system-prompt.ts';
import type { AppConfig } from '../../config/config.ts';
import type { PersonaId } from '../../core/persona.ts';
import type { ModelProvider } from '../../engines/llm/index.ts';
import { Session } from '../../session/session.ts';
import type { MemoryPort } from '../../storage/memory-store.ts';
import type { DeskRosterEntry } from '../../tools/agent/delegate.ts';
import type { PlanStep } from '../../tools/agent/plan.ts';
import { ToolExecutor } from '../../tools/executor.ts';
import type { Logger } from '../../types.ts';

export class AgentError extends Error {
  readonly code: 'invalid-request' | 'timeout' | 'cancelled' | 'iteration-limit' | 'tool-limit' | 'policy-denied' | 'tool-failed' | 'invalid-provider-response';

  constructor(
    message: string,
    code: AgentError['code'],
  ) {
    super(message);
    this.name = 'AgentError';
    this.code = code;
  }
}

/** A live, human-readable description of one tool call, for the UI or terminal. */
export interface ToolActivity {
  readonly id: string;
  readonly toolId: string;
  readonly label: string;
  readonly status: 'running' | 'done' | 'failed' | 'rejected';
  readonly detail?: string;
}

/** One finished (or refused) tool step, as the step governor sees it. */
export interface GovernedStep {
  readonly toolId: string;
  readonly arguments: Readonly<Record<string, unknown>>;
  /** False when the tool failed or the loop refused the call. */
  readonly ok: boolean;
  /** The tool message the model sees (JSON), used to tell new results from repeats. */
  readonly result: string;
}

/** What the governor wants after a step: carry on, nudge the model once, or stop the run. */
export type GovernorVerdict =
  | { readonly kind: 'continue' }
  | { readonly kind: 'nudge'; readonly message: string }
  | { readonly kind: 'stop'; readonly message: string };

/**
 * Budgets and loop prevention (spec §7.2–7.3), implemented outside the agent
 * (empire/governance/resources.ts) and enforced by the loop: a `stop` ends the
 * run with that honest message, a `nudge` travels as a user message with the
 * next model call only (the system prompt and tools never change).
 */
export interface StepGovernor {
  /** Before each model call (wall clock). */
  beforeModelCall(): GovernorVerdict;
  /** After each tool step, including calls the loop refused. */
  afterTool(step: GovernedStep): GovernorVerdict;
}

export interface AgentOptions {
  readonly provider: ModelProvider;
  readonly tools: ToolExecutor;
  readonly config: AppConfig;
  readonly session: Session;
  readonly logger: Logger;
  readonly onText?: (text: string) => void;
  /**
   * Check before speak (spec §4.2): when set, streamed text is held to clause
   * boundaries and each clause reaches onText only after this approves the
   * response drafted so far; the complete final text is checked too. On a
   * refusal nothing more streams in this request, the draft is dropped (never
   * stored), and the model is asked once more with a corrective nudge (same
   * system prompt and tools). A second refusal ends the request with
   * `vetFallback`. Leave it unset when there is nothing to protect: no buffering.
   */
  readonly vetText?: (text: string) => boolean | Promise<boolean>;
  /** What the request ends with when the regenerated draft is refused too. */
  readonly vetFallback?: string;
  readonly onToolActivity?: (activity: ToolActivity) => void;
  /** Receives the agent's checklist whenever it calls update_plan. */
  readonly onPlan?: (steps: readonly PlanStep[]) => void;
  /** Spoken request: ask for a short reply (fewer tokens, faster, and pleasant to hear). */
  readonly voice?: boolean;
  /** Plan mode: look around with read-only tools and reply with a plan; nothing is changed or run. */
  readonly planOnly?: boolean;
  /** Pictures attached to this request (base64), sent with it to a vision model. */
  readonly images?: readonly string[];
  /**
   * Only these tools may run (a helper such as explore). The model still sees
   * the full tool list, so the cached prompt matches; others are refused.
   */
  readonly allowedTools?: ReadonlySet<string>;
  /** How a helper refers to itself when it asks for a tool outside allowedTools. */
  readonly helperRole?: string;
  /** Which assistant (name, gender, focus) answers. */
  readonly persona?: PersonaId;
  /** The twin's identity card, rendered; goes in the per-turn context. */
  readonly identity?: string;
  /** Spec §3.3 anti-drift reminder for this turn (rendered by empire/twins), placed near the end of the context. */
  readonly identityReminder?: string;
  /** The twin's evolving self (spec §3.2), rendered by empire/twins; per-turn context, after the identity card. */
  readonly twinSelf?: string;
  /** The twin's one mood sentence (spec §5), rendered by empire/twins; per-turn context only, never the system prompt. */
  readonly mood?: string;
  /** The twin's own routine chunk now (spec §3.3 "today's plan chunk"), labelled as imagined; per-turn context only. */
  readonly plan?: string;
  /** A wellbeing hint for this turn (spec §11: long screen time, late night), from empire/governance; per-turn context only. */
  readonly wellbeing?: string;
  /** The owner-taught skills this turn may use (ADR-0040), name and when-to-use only; per-turn context only. */
  readonly skills?: string;
  /** User-written character for that assistant, woven into the system prompt. */
  readonly character?: string;
  /** The spoken reply is read by a voice that handles Devanagari (the natural voice). */
  readonly devanagariVoice?: boolean;
  /** Lasting facts from earlier conversations, shown in the system prompt. */
  readonly memory?: MemoryPort;
  /** Incognito: this conversation writes no memory. Said in the per-turn context only. */
  readonly incognito?: boolean;
  /**
   * The desks the twin may delegate to (from data/desks, fixed per process).
   * Named in the system prompt when the delegate tool is present; pass the
   * same roster to every run so the cached prompt prefix holds.
   */
  readonly team?: readonly DeskRosterEntry[];
  /** Budgets and loop prevention for this run (spec §7.3); absent = only the config limits apply. */
  readonly governor?: StepGovernor;
  /** Overrides environment discovery (used by tests). */
  readonly environment?: AgentEnvironment;
}
