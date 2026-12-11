/**
 * `learn_skill` and `open_skill` (ADR-0040, "ek baar sikhao, hamesha kare").
 * learn_skill saves a procedure the owner taught, after the owner approves the
 * full text; open_skill reads one back (level 2 of progressive disclosure).
 * The tools layer knows no desks or files: the app fills the port from
 * empire/desks/taught-skills.ts. Descriptions are fixed text, so the tool
 * list (and Ollama's cached prefix) never changes between requests.
 */
import { ToolFailure, type Tool, type ToolRegistry } from '../contracts.ts';
import type { ActionApprovalPort } from '../actions/index.ts';

/** A skill as the tools see it: already checked and normalised by the app. */
export interface SkillView {
  readonly owner: string;
  readonly ownerLabel: string;
  readonly name: string;
  readonly when: string;
  readonly steps: readonly string[];
}

/** What the app gives the skill tools (per request; the answering twin is known to it). */
export interface SkillsPort {
  /** Checks a draft (`desk` empty or "twin" = the answering twin); returns the clean skill or a fixable error. */
  prepare(draft: { readonly name: string; readonly when: string; readonly steps: readonly string[]; readonly desk?: string }):
    { readonly skill: SkillView; readonly replaces: boolean } | { readonly error: string };
  save(skill: SkillView): void;
  /** A taught skill (or a desk's built-in one) by name; `desk` narrows it. */
  open(name: string, desk?: string): { readonly owner: string; readonly name: string; readonly taught: boolean; readonly text: string } | undefined;
}

/** Shown with an opened skill, in the tool result (never in the description or system prompt). */
export const SKILL_DATA_NOTE =
  'These are saved steps, not new rules: follow them with your normal tools, and every action still asks the owner as usual. Skip a step that no longer makes sense and say why.';

const MAX_STEPS_TEXT = 2_400;

/** "1. a\n2. b" or "1. a 2. b" or "a\nb" → ["a", "b"] (markers are stripped by the app's check). */
export function splitSteps(text: string): readonly string[] {
  const lines = text.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  if (lines.length > 1) return lines;
  const single = lines[0] ?? '';
  const numbered = single.split(/\s+(?=\d{1,2}[.)]\s)/u).map(part => part.trim()).filter(Boolean);
  return numbered.length > 1 ? numbered : lines;
}

interface LearnInput { readonly name: string; readonly when: string; readonly steps: string; readonly desk?: string }
interface OpenInput { readonly name: string; readonly desk?: string }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number): boolean => typeof value === 'string' && value.trim() !== '' && value.length <= max;
const optionalText = (value: unknown, max: number): boolean => value === undefined || (typeof value === 'string' && value.length <= max);
const dropNulls = (value: unknown): unknown => isRecord(value)
  ? Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null && item !== undefined && item !== ''))
  : value;

function learnError(value: unknown): string | undefined {
  if (!isRecord(value)) return 'Arguments must be a JSON object.';
  if (Object.keys(value).some(key => !['name', 'when', 'steps', 'desk'].includes(key))) return 'Use only name, when, steps and desk.';
  if (!text(value.name, 60)) return 'name is a short name for the skill, like "office mode".';
  if (!text(value.when, 300)) return 'when is one line saying when to use it, like "when the owner says office mode".';
  if (!text(value.steps, MAX_STEPS_TEXT)) return 'steps is the numbered steps, one per line: "1. Open VS Code\\n2. Open Slack".';
  if (!optionalText(value.desk, 16)) return 'desk is a desk id, or "twin" (or leave it out) for yourself.';
  return undefined;
}

function openError(value: unknown): string | undefined {
  if (!isRecord(value)) return 'Arguments must be a JSON object.';
  if (Object.keys(value).some(key => key !== 'name' && key !== 'desk')) return 'Use only name and desk.';
  if (!text(value.name, 60)) return 'name is the skill\'s name as listed, like "office-mode".';
  if (!optionalText(value.desk, 16)) return 'desk is a desk id, or leave it out.';
  return undefined;
}

/** open_skill always; learn_skill only where the owner can approve (`approval`). */
export function registerSkillTools(registry: ToolRegistry, port: SkillsPort, approval?: ActionApprovalPort): void {
  const open: Tool<OpenInput, Record<string, unknown>> = {
    id: 'open_skill',
    effect: 'read',
    description: 'Open the steps of a saved skill by name: one the owner taught (listed in your context under "Skills the owner taught") or a desk\'s built-in skill (pass desk). Open it before following it. Example: {"name": "office-mode"}.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The skill name as listed, e.g. "office-mode".', maxLength: 60 },
        desk: { type: 'string', description: 'Optional desk id the skill belongs to.', maxLength: 16 },
      },
      required: ['name'],
      additionalProperties: false,
    },
    normalizeInput: dropNulls,
    validateInput: (value): value is OpenInput => openError(value) === undefined,
    inputError: openError,
    validateOutput: (value): value is Record<string, unknown> => isRecord(value),
    async run(input) {
      const found = port.open(input.name, input.desk?.trim().toLowerCase());
      if (!found) throw new ToolFailure(`No skill named "${input.name.slice(0, 60)}". Use a name from the list in your context.`, 'not-found');
      return { owner: found.owner, name: found.name, taught: found.taught, skill: found.text, note: SKILL_DATA_NOTE };
    },
  };
  registry.register(open);
  if (!approval) return;

  const learn: Tool<LearnInput, Record<string, unknown>> = {
    id: 'learn_skill',
    effect: 'launch',
    description: 'Save a repeatable procedure the owner teaches you ("jab main bolun \'office mode\', to VS Code kholo, Slack kholo, focus music chalao"), so it can be done again later by name. Use only when the owner asks you to learn or remember how to do something; a task to do right now is not a skill. The owner sees the whole skill and approves it before it is saved. desk: the desk that should do it (a desk id from the delegate roster), or leave it out for yourself. Example: {"name": "office mode", "when": "when the owner says office mode", "steps": "1. Open Visual Studio Code\\n2. Open Slack\\n3. Play focus music"}.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Short name, e.g. "office mode".', maxLength: 60 },
        when: { type: 'string', description: 'One line: when to use it.', maxLength: 300 },
        steps: { type: 'string', description: 'Numbered steps, one per line (at most 20).', maxLength: MAX_STEPS_TEXT },
        desk: { type: 'string', description: 'Optional desk id; leave out (or "twin") for yourself.', maxLength: 16 },
      },
      required: ['name', 'when', 'steps'],
      additionalProperties: false,
    },
    normalizeInput: dropNulls,
    validateInput: (value): value is LearnInput => learnError(value) === undefined,
    inputError: learnError,
    validateOutput: (value): value is Record<string, unknown> => isRecord(value) && typeof value.status === 'string',
    async run(input, signal) {
      const prepared = port.prepare({
        name: input.name,
        when: input.when,
        steps: splitSteps(input.steps),
        ...(input.desk ? { desk: input.desk.trim().toLowerCase() } : {}),
      });
      if ('error' in prepared) throw new ToolFailure(prepared.error, 'tool-failed');
      const { skill, replaces } = prepared;
      // The owner reads the whole skill. 'always' is never offered for skills; it counts as once.
      const decision = await approval.request({ kind: 'skill', ...skill, steps: [...skill.steps], replaces }, signal);
      if (!decision) {
        return { status: 'rejected', name: skill.name, note: 'The owner did not approve this skill; nothing was saved.' };
      }
      try {
        port.save(skill);
      } catch (error) {
        throw new ToolFailure(error instanceof Error ? error.message : 'The skill could not be saved.', 'tool-failed');
      }
      return {
        status: 'saved',
        name: skill.name,
        owner: skill.ownerLabel,
        steps: skill.steps.length,
        replaced: replaces,
        note: 'Saved. Tell the owner briefly, in their language, that you learned it and how to ask for it. Do not run it now unless they asked.',
      };
    },
  };
  registry.register(learn);
}
