/**
 * WhatsApp and Slack drafts on the Mac. A draft opens in the app through its
 * deep link (`/usr/bin/open`, argument array, no shell); nothing here presses
 * send. WhatsApp types the text into the chat; Slack links cannot carry text,
 * so it goes to the clipboard (`pbcopy`) and Slack opens on the channel.
 */
import { slackUrl, waMeUrl, whatsappUrl, type MessageDraft, type MessageDraftPort, type MessageDraftResult } from '../../core/messages.ts';
import { runProcess, type RunProcess } from './process.ts';

const OPEN = '/usr/bin/open';
const PBCOPY = '/usr/bin/pbcopy';
const LIMITS = { timeoutMs: 10_000, maxBytes: 2_000 } as const;

export class MacMessageDrafts implements MessageDraftPort {
  readonly #run: RunProcess;

  constructor(run: RunProcess = runProcess) {
    this.#run = run;
  }

  async open(draft: MessageDraft, signal: AbortSignal): Promise<MessageDraftResult> {
    if (draft.app === 'whatsapp') {
      const who = draft.phone === undefined ? 'WhatsApp (pick the chat)' : `WhatsApp to +${draft.phone}`;
      if (await this.#open(whatsappUrl(draft), signal)) {
        return { openedIn: 'app', detail: `Opened the draft in ${who}. It is not sent; the owner presses send.` };
      }
      // No WhatsApp app: the same draft through wa.me in the default browser.
      if (await this.#open(waMeUrl(draft), signal)) {
        return { openedIn: 'browser', detail: `WhatsApp is not installed, so the draft opened through wa.me in the browser (${who}). It is not sent; the owner presses send.` };
      }
      throw new Error('WhatsApp could not be opened.');
    }
    const copied = await this.#run(PBCOPY, [], signal, { ...LIMITS, stdin: draft.text });
    if (copied.code !== 0) throw new Error('The clipboard could not be set.');
    if (!(await this.#open(slackUrl(draft), signal))) throw new Error('Slack could not be opened. Is the Slack app installed?');
    const where = draft.channel === undefined ? 'Slack' : `Slack on ${draft.channel}`;
    return { openedIn: 'app', copied: true, detail: `Opened ${where} and copied the text to the clipboard; the owner pastes it (Cmd+V) and sends it. Nothing was sent.` };
  }

  async #open(url: string, signal: AbortSignal): Promise<boolean> {
    try {
      return (await this.#run(OPEN, [url], signal, LIMITS)).code === 0;
    } catch (error) {
      if (signal.aborted) throw error;
      return false;
    }
  }
}
