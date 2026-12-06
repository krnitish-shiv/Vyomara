import { ToolFailure, type Tool, type ToolRegistry } from '../contracts.ts';

/**
 * Goes with every report, in the tool RESULT (not the description or the
 * system prompt, which must stay byte-identical for the prompt cache): desks,
 * and Badal on the cloud especially, report in English; the twin must not paste
 * that, but say it in its own voice and the owner's language.
 */
export const DELEGATE_HANDBACK_NOTE =
  'This report is for you, not for the user. Retell it in your own voice and in the language the user is using (Roman Hinglish when they speak Hinglish, never Devanagari on screen), even when the report is in English. Keep names, numbers, dates and paths exact; do not paste the report as it is.';

/** One desk the twin may hand work to (the app fills these from data/desks). */
export interface DeskRosterEntry {
  readonly id: string;
  readonly name: string;
  /** One line for the twin: when to hand work to this desk. */
  readonly when: string;
  /** Old member ids that now mean this desk (e.g. "lipi" → sandesh). */
  readonly formerly?: readonly string[];
}

/**
 * What a desk's report gives the twin (the app parses and cleans it; the
 * tools layer knows no desks). Untrusted data: the twin retells it.
 */
export interface DelegateReport {
  readonly status: string;
  readonly summary: string;
  readonly open_questions?: readonly string[];
  readonly owner_decisions?: readonly { readonly question: string; readonly options: readonly string[] }[];
  /** The clean-context verifier's verdict on the desk's code change, when one ran. */
  readonly verification?: { readonly verdict: string; readonly reasons: readonly string[]; readonly missing: readonly string[] };
}

/**
 * Filled in by the app: the roster (fixed per process, so the tool text never
 * changes between requests) and, per request, a runner for a desk.
 */
export interface DelegatePort {
  roster?: readonly DeskRosterEntry[];
  run?: (deskId: string, task: string, signal: AbortSignal) => Promise<DelegateReport>;
}

interface Input { readonly member: string; readonly task: string }

/** The roster entry a model-written member names: id or old id, any case ("Lipi" → sandesh). */
export function findRosterEntry(roster: readonly DeskRosterEntry[] | undefined, member: unknown): DeskRosterEntry | undefined {
  if (typeof member !== 'string') return undefined;
  const key = member.trim().toLowerCase();
  return roster?.find(entry => entry.id === key || entry.formerly?.includes(key));
}

/**
 * `delegate` hands a self-contained task to one of the twins' desks. The desk
 * works in its own context with its own tool whitelist (effects still need
 * the user's approval) and returns a report for the twin to pass on.
 */
export function registerDelegateTool(registry: ToolRegistry, port: DelegatePort): void {
  // Read once: the description and schema must stay byte-identical for the whole process.
  const team = port.roster ?? [];
  const ids = team.map(entry => entry.id);
  const roster = team.map(entry => `${entry.id} (${entry.when})`).join('; ');
  const tool: Tool<Input, Record<string, unknown>> = {
    id: 'delegate',
    effect: 'read',
    longRunning: true,
    description: `Hand a self-contained task to a specialist on your inner team, who works on it in their own context and reports back to you. Team: ${roster}. Write the task so it stands alone: what to find or produce, every detail the user gave (dates, budget, paths, tone), and what to report. You stay the one talking to the user; pass the report on in your own words.`,
    parameters: {
      type: 'object',
      properties: {
        member: { type: 'string', pattern: `^(?:${ids.join('|')})$`, description: `Who takes the task: ${ids.join(', ')}.`, maxLength: 16 },
        task: { type: 'string', description: 'The complete, standalone task with all details and what to report.', maxLength: 3_000 },
      },
      required: ['member', 'task'],
      additionalProperties: false,
    },
    // Models sometimes write the name as shown ("Khoj") or an old member id ("lipi"); accept both.
    normalizeInput: value => {
      if (typeof value !== 'object' || value === null || typeof (value as { member?: unknown }).member !== 'string') return value;
      const member = (value as { member: string }).member;
      return { ...value, member: findRosterEntry(team, member)?.id ?? member.trim().toLowerCase() };
    },
    validateInput: (value): value is Input => typeof value === 'object' && value !== null
      && ids.includes((value as { member?: unknown }).member as string)
      && typeof (value as { task?: unknown }).task === 'string' && (value as { task: string }).task.trim().length >= 10
      && Object.keys(value).every(key => key === 'member' || key === 'task'),
    inputError: () => `member must be one of ${ids.join(', ')}, and task a complete request of at least a few words.`,
    validateOutput: (value): value is Record<string, unknown> => typeof value === 'object' && value !== null,
    async run(input, signal) {
      if (!port.run) throw new ToolFailure('The inner team is not available here; do the task yourself with your own tools.', 'unsupported-operation');
      const report = await port.run(input.member, input.task.trim(), signal);
      return {
        member: findRosterEntry(team, input.member)?.name ?? input.member,
        status: report.status,
        summary: report.summary,
        ...(report.open_questions && report.open_questions.length > 0 ? { open_questions: report.open_questions } : {}),
        ...(report.owner_decisions && report.owner_decisions.length > 0 ? { owner_decisions: report.owner_decisions } : {}),
        ...(report.verification ? { verification: report.verification } : {}),
        note: DELEGATE_HANDBACK_NOTE,
      };
    },
  };
  registry.register(tool);
}
