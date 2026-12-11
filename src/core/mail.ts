/**
 * The owner's Mac Mail as plain data (spec §6.2, desk 3 Sandesh "Mail"): the
 * port the mail tool uses and the Mac connector implements. Layer 0, so both
 * sides can import it. There is deliberately no send: a draft is opened in
 * Mail and the owner sends it.
 */
export interface MailSummary {
  /** Mail's own message id, used by `read`. */
  readonly id: number;
  readonly from: string;
  readonly subject: string;
  /** Local time received, "2026-12-07T15:00". */
  readonly date: string;
  readonly unread: boolean;
}

export interface MailMessage extends MailSummary {
  readonly body: string;
}

export type MailAction =
  | { readonly kind: 'inbox'; readonly limit: number; readonly unreadOnly: boolean }
  | { readonly kind: 'read'; readonly id: number }
  | { readonly kind: 'draft'; readonly to: readonly string[]; readonly subject: string; readonly body: string };

export interface MailResult {
  readonly detail: string;
  readonly messages?: readonly MailSummary[];
  readonly message?: MailMessage;
}

export interface MailPort {
  perform(action: MailAction, signal: AbortSignal): Promise<MailResult>;
}
