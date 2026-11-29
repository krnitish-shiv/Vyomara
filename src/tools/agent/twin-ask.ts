import { ToolFailure, type Tool, type ToolRegistry } from '../contracts.ts';

/** Filled in per request with a runner for the other twin (see app/twin-ask.ts). */
export interface TwinAskPort {
  ask?: (question: string, signal: AbortSignal) => Promise<string>;
}

interface Input { readonly question: string }

/**
 * `ask_twin` (spec §3.4, the quiet ask): one twin asks the other a short
 * question. The other twin answers in a line from what both of them may know
 * (never a private vault, never a secret), uses no tools and never speaks
 * aloud. Registered on every request so the tool list stays the same.
 */
export function registerTwinAskTool(registry: ToolRegistry, port: TwinAskPort): void {
  const tool: Tool<Input, Record<string, unknown>> = {
    id: 'ask_twin',
    effect: 'read',
    description: 'Quietly ask your twin (the other of Vyom and Vyomara) one short question: what they know about the owner, what the owner told them, or their opinion. They answer in a line from what they may share with you. Use it when your twin may know something you do not. Never ask them to do a task, and never pretend they said something they did not.',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'One short question for your twin, in English or Hinglish.', maxLength: 500 },
      },
      required: ['question'],
      additionalProperties: false,
    },
    validateInput: (value): value is Input => typeof value === 'object' && value !== null
      && typeof (value as { question?: unknown }).question === 'string'
      && (value as { question: string }).question.trim().length >= 3
      && Object.keys(value).every(key => key === 'question'),
    inputError: () => 'question must be one short question of a few words.',
    validateOutput: (value): value is Record<string, unknown> => typeof value === 'object' && value !== null,
    async run(input, signal) {
      if (!port.ask) throw new ToolFailure('Your twin is not reachable here; answer from what you know.', 'unsupported-operation');
      const answer = await port.ask(input.question.trim(), signal);
      return { answer, note: 'Your twin said this quietly; pass it on in your own words if it helps the owner.' };
    },
  };
  registry.register(tool);
}
