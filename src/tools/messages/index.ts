/**
 * draft_message: a WhatsApp or Slack message prepared for the owner (spec §6
 * Doot layer, desk 3 Sandesh). The owner approves a card showing the app, the
 * recipient, and the full text; then the draft opens in the app and the owner
 * sends it ("bhejne se pehle aap dekho"). There is no send action anywhere.
 * The Mac side is connectors/mac/messages.ts.
 */
import { ToolFailure, type Tool, type ToolRegistry } from '../contracts.ts';
import type { ActionApprovalPort } from '../actions/index.ts';
import { MAX_MESSAGE_CHARS, normalizePhone, SLACK_CONVERSATION, SLACK_TEAM, type MessageDraft, type MessageDraftPort } from '../../core/messages.ts';

export type { MessageDraft, MessageDraftPort, MessageDraftResult } from '../../core/messages.ts';

const APPS = ['whatsapp', 'slack'];
const KEYS = ['app', 'to', 'team', 'text'];

interface DraftInput {
  readonly app: string;
  readonly to?: string;
  readonly team?: string;
  readonly text: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function dropNulls(value: unknown): unknown {
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null && item !== undefined && item !== ''));
}

function inputError(value: unknown): string | undefined {
  if (!isRecord(value)) return 'Arguments must be a JSON object.';
  if (Object.keys(value).some(key => !KEYS.includes(key))) return `Use only ${KEYS.join(', ')}. There is no send: the owner sends the draft.`;
  if (typeof value.app !== 'string' || !APPS.includes(value.app)) return 'app must be whatsapp or slack.';
  if (typeof value.text !== 'string' || value.text.trim() === '' || value.text.length > MAX_MESSAGE_CHARS) return `text must be the full message, 1–${MAX_MESSAGE_CHARS} characters.`;
  if (value.to !== undefined && typeof value.to !== 'string') return 'to must be a string.';
  if (value.team !== undefined && typeof value.team !== 'string') return 'team must be a string.';
  if (value.app === 'whatsapp') {
    if (value.team !== undefined) return 'team is only for slack.';
    if (value.to !== undefined && normalizePhone(value.to) === undefined) return 'to must be a phone number with its country code, e.g. "+91 98765 43210" (not a name; leave to out and the owner picks the chat).';
  } else {
    if (value.team !== undefined && !SLACK_TEAM.test(value.team)) return 'team must be a Slack workspace id like T01ABCDE (not a name); leave it out to just open Slack.';
    if (value.to !== undefined && !SLACK_CONVERSATION.test(value.to)) return 'to must be a Slack channel or user id like C01ABCDE or U01ABCDE (not a #name); leave it out and the owner picks the channel.';
    if (value.to !== undefined && value.team === undefined) return 'A Slack channel or user needs team (the workspace id, T…) too; or leave both out.';
  }
  return undefined;
}

export function draftFor(input: DraftInput): MessageDraft {
  if (input.app === 'whatsapp') {
    const phone = input.to === undefined ? undefined : normalizePhone(input.to);
    return { app: 'whatsapp', text: input.text, ...(phone === undefined ? {} : { phone }) };
  }
  return { app: 'slack', text: input.text, ...(input.team === undefined ? {} : { team: input.team }), ...(input.to === undefined ? {} : { channel: input.to }) };
}

/** What the approval card shows: app, recipient, and the whole text (it is short by design). */
export function describeDraft(draft: MessageDraft): string {
  if (draft.app === 'whatsapp') {
    const to = draft.phone === undefined ? 'a chat you pick' : `+${draft.phone}`;
    return `Open a WhatsApp draft (not sent; you send it) to ${to}. If WhatsApp is not installed it opens through wa.me in the browser.\n${draft.text}`;
  }
  const to = draft.channel === undefined ? 'Slack (you pick the channel)' : `Slack ${draft.channel} in workspace ${draft.team ?? ''}`;
  return `Copy this text to the clipboard and open ${to} (not sent; you paste and send it):\n${draft.text}`;
}

export function registerMessageDraftTool(registry: ToolRegistry, drafts: MessageDraftPort, approval: ActionApprovalPort): void {
  const tool: Tool<DraftInput, Record<string, unknown>> = {
    id: 'draft_message',
    effect: 'launch',
    description: 'Prepare a WhatsApp or Slack message and open it in the app for the owner to send, after the owner approves the card (recipient and full text). whatsapp: to is a phone number with country code ("+91 98765 43210"), or leave it out to let the owner pick the chat. slack: team (workspace id T…) and to (channel C… or user U… id); the text goes to the clipboard because Slack links cannot carry text. Vyomara never sends: never say a message was sent.',
    parameters: {
      type: 'object',
      properties: {
        app: { type: 'string', description: 'whatsapp or slack.', maxLength: 8 },
        to: { type: 'string', description: 'whatsapp: phone with country code. slack: channel or user id (C…/U…).', maxLength: 40 },
        team: { type: 'string', description: 'slack only: workspace id (T…).', maxLength: 24 },
        text: { type: 'string', description: 'The full message text.', maxLength: MAX_MESSAGE_CHARS },
      },
      required: ['app', 'text'],
      additionalProperties: false,
    },
    normalizeInput: dropNulls,
    validateInput: (value): value is DraftInput => inputError(value) === undefined,
    inputError,
    validateOutput: (value): value is Record<string, unknown> => isRecord(value) && typeof value.status === 'string',
    async run(input, signal) {
      const draft = draftFor(input);
      const approved = await approval.request({ kind: 'system', action: 'message_draft', detail: describeDraft(draft) }, signal);
      if (!approved) return { status: 'rejected', app: draft.app, sent: false, detail: 'The owner did not approve; nothing was opened.' };
      try {
        const result = await drafts.open(draft, signal);
        return { status: 'opened', app: draft.app, sent: false, openedIn: result.openedIn, ...(result.copied ? { copied: true } : {}), detail: result.detail };
      } catch {
        if (signal.aborted) throw new ToolFailure('Cancelled.', 'tool-failed');
        throw new ToolFailure(`${draft.app === 'whatsapp' ? 'WhatsApp' : 'Slack'} could not be opened on this Mac. Give the owner the text to send by hand.`, 'tool-failed');
      }
    },
  };
  registry.register(tool);
}
