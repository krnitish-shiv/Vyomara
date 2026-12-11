/**
 * Chat drafts in WhatsApp and Slack (spec §6, Doot layer, desk 3 Sandesh):
 * the port the draft_message tool uses and the Mac connector implements, plus
 * the pure deep-link builders both sides share. Layer 0. There is deliberately
 * no send: the draft is opened in the app and the owner sends it
 * ("bhejne se pehle aap dekho").
 */

/** WhatsApp's own limit is far higher; a chat message longer than this is a document. */
export const MAX_MESSAGE_CHARS = 4_000;

export type MessageDraft =
  /** `phone` is digits only with the country code ("919876543210"); without it WhatsApp asks for the chat. */
  | { readonly app: 'whatsapp'; readonly phone?: string; readonly text: string }
  /**
   * Slack deep links cannot carry text, so the text goes to the clipboard and
   * the app opens on the workspace (`team`, "T…"), and the channel or person
   * (`channel`, "C…"/"G…"/"D…" or a user id "U…"/"W…") when given.
   */
  | { readonly app: 'slack'; readonly team?: string; readonly channel?: string; readonly text: string };

export interface MessageDraftResult {
  readonly detail: string;
  /** Where the draft opened: the app, or (WhatsApp without the app) wa.me in the browser. */
  readonly openedIn: 'app' | 'browser';
  /** Slack: the text was put on the clipboard for the owner to paste. */
  readonly copied?: boolean;
}

export interface MessageDraftPort {
  open(draft: MessageDraft, signal: AbortSignal): Promise<MessageDraftResult>;
}

/** Slack workspace ids start with T (Enterprise Grid: E). */
export const SLACK_TEAM = /^[TE][A-Z0-9]{2,20}$/u;
/** Channel (C), private group (G), direct message (D), or a user (U, W). */
export const SLACK_CONVERSATION = /^[CGDUW][A-Z0-9]{2,20}$/u;

/**
 * "+91 98765-43210", "0091 98765 43210", "919876543210" -> "919876543210".
 * Undefined when it is not 11–15 digits with a country code: a bare
 * 10-digit number is refused because its country is a guess.
 */
export function normalizePhone(value: string): string | undefined {
  const trimmed = value.trim();
  if (!/^\+?[\d\s().-]+$/u.test(trimmed)) return undefined;
  let digits = trimmed.replace(/\D/gu, '');
  if (!trimmed.startsWith('+') && digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) return undefined;
  return digits.length >= 11 && digits.length <= 15 ? digits : undefined;
}

/** The whatsapp:// link that opens a chat with the text typed in (not sent). */
export function whatsappUrl(draft: { readonly phone?: string; readonly text: string }): string {
  const phone = draft.phone === undefined ? '' : `phone=${draft.phone}&`;
  return `whatsapp://send?${phone}text=${encodeURIComponent(draft.text)}`;
}

/** The same draft through wa.me, for a Mac without the WhatsApp app. */
export function waMeUrl(draft: { readonly phone?: string; readonly text: string }): string {
  return `https://wa.me/${draft.phone ?? ''}?text=${encodeURIComponent(draft.text)}`;
}

/** slack://channel, slack://user, or slack://open (ids are checked before they get here). */
export function slackUrl(draft: { readonly team?: string; readonly channel?: string }): string {
  if (draft.team === undefined) return 'slack://open';
  const team = encodeURIComponent(draft.team);
  if (draft.channel === undefined) return `slack://open?team=${team}`;
  const kind = /^[UW]/u.test(draft.channel) ? 'user' : 'channel';
  return `slack://${kind}?team=${team}&id=${encodeURIComponent(draft.channel)}`;
}
