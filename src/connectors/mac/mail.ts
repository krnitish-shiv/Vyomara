/**
 * Mail through the Mac's own Mail app (JavaScript for Automation via
 * osascript). The request goes in as one JSON argument and is parsed inside
 * the script: nothing the model wrote is ever spliced into script text. No
 * script here sends mail: a draft is opened as a visible new message for the
 * owner to send. macOS asks the owner once for Automation access to Mail.
 */
import type { MailAction, MailMessage, MailPort, MailResult, MailSummary } from '../../core/mail.ts';
import { runJxa, type RunJxa } from './planner.ts';

/** Messages looked at (newest first) when only unread ones are wanted. */
const SCAN_LIMIT = 300;
/** Characters of a body read from Mail; the tool trims further. */
const BODY_LIMIT = 20_000;

const PRELUDE = `
function pad(n) { return (n < 10 ? '0' : '') + n; }
function local(d) { return d ? d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) : ''; }
function summary(m) { return { id: m.id(), from: String(m.sender() || ''), subject: String(m.subject() || ''), date: local(m.dateReceived()), unread: !m.readStatus() }; }
`;

const INBOX = `${PRELUDE}
function run(argv) {
  var req = JSON.parse(argv[0]);
  var all = Application('Mail').inbox.messages;
  var n = Math.min(all.length, ${SCAN_LIMIT});
  var out = [];
  for (var i = 0; i < n && out.length < req.limit; i++) {
    var m = all[i];
    if (req.unreadOnly && m.readStatus()) continue;
    out.push(summary(m));
  }
  out.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  return JSON.stringify(out);
}`;

const READ = `${PRELUDE}
function run(argv) {
  var req = JSON.parse(argv[0]);
  var found = Application('Mail').inbox.messages.whose({ id: req.id })();
  if (found.length === 0) return JSON.stringify(null);
  var m = found[0];
  var item = summary(m);
  item.body = String(m.content() || '').slice(0, ${BODY_LIMIT});
  return JSON.stringify(item);
}`;

/** Opens a new message window in Mail with the draft filled in. It is never sent from here. */
const DRAFT = `
function run(argv) {
  var req = JSON.parse(argv[0]);
  var app = Application('Mail');
  var msg = app.OutgoingMessage({ subject: req.subject, content: req.body, visible: true });
  app.outgoingMessages.push(msg);
  req.to.forEach(function (address) { msg.toRecipients.push(app.Recipient({ address: address })); });
  app.activate();
  return JSON.stringify({ opened: true });
}`;

function parseJson<T>(text: string): T {
  try {
    return JSON.parse(text.trim()) as T;
  } catch {
    throw new Error('Mail gave an answer Vyomara could not read.');
  }
}

export class MacMail implements MailPort {
  readonly #run: RunJxa;

  constructor(run: RunJxa = runJxa) {
    this.#run = run;
  }

  async perform(action: MailAction, signal: AbortSignal): Promise<MailResult> {
    const request = JSON.stringify(action);
    switch (action.kind) {
      case 'inbox': {
        const messages = parseJson<MailSummary[]>(await this.#run(INBOX, [request], signal));
        const unread = messages.filter(message => message.unread).length;
        return { detail: messages.length === 0 ? (action.unreadOnly ? 'No unread messages.' : 'The inbox is empty.') : `${messages.length} message${messages.length === 1 ? '' : 's'}, ${unread} unread.`, messages };
      }
      case 'read': {
        const message = parseJson<MailMessage | null>(await this.#run(READ, [request], signal));
        if (!message) return { detail: `No inbox message with id ${action.id}. List the inbox again for current ids.` };
        return { detail: `Message from ${message.from}.`, message };
      }
      case 'draft': {
        parseJson<{ opened: boolean }>(await this.#run(DRAFT, [request], signal));
        return { detail: `Opened a draft to ${action.to.join(', ')} in Mail. It is not sent; the owner reviews and sends it.` };
      }
    }
  }
}
