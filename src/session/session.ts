import { randomUUID } from 'node:crypto';

export interface SessionToolCall {
  readonly toolId: string;
  readonly arguments: Readonly<Record<string, unknown>>;
}

export type SessionMessage =
  | {
    readonly role: 'user';
    readonly content: string;
    readonly images?: readonly string[];
    /**
     * Facts from the app for this turn (date, project, git state, memories),
     * sent ahead of the message. Kept out of the system prompt so that it and
     * the tool list never change within a conversation (see buildTurnContext).
     */
    readonly context?: string;
  }
  | { readonly role: 'assistant'; readonly content: string; readonly kind?: never }
  | {
    readonly role: 'assistant';
    readonly kind: 'tool-call';
    readonly content: string;
    readonly toolCalls: readonly SessionToolCall[];
  }
  | { readonly role: 'tool'; readonly toolId: string; readonly content: string };

function copyMessage(message: SessionMessage): SessionMessage {
  if (message.role === 'assistant' && message.kind === 'tool-call') {
    return {
      role: 'assistant',
      kind: 'tool-call',
      content: message.content,
      toolCalls: message.toolCalls.map(call => ({
        toolId: call.toolId,
        arguments: structuredClone(call.arguments),
      })),
    };
  }
  return { ...message };
}

export class Session {
  readonly #messages: SessionMessage[] = [];
  readonly id: string;

  constructor(id: string = randomUUID(), initialMessages: readonly SessionMessage[] = []) {
    this.id = id;
    for (const message of initialMessages) this.add(message);
  }

  add(message: SessionMessage): void {
    this.#messages.push(copyMessage(message));
  }

  messages(): readonly SessionMessage[] {
    return this.#messages.map(copyMessage);
  }

  /**
   * Replaces the text of the assistant message at `index` (a tool-call message
   * keeps its calls). Used when a reply must not be kept as written, such as a
   * blocked privacy leak. Returns false when `index` is not an assistant message.
   */
  replaceAssistantContent(index: number, content: string): boolean {
    const message = this.#messages[index];
    if (message?.role !== 'assistant') return false;
    this.#messages[index] = copyMessage({ ...message, content });
    return true;
  }
}
