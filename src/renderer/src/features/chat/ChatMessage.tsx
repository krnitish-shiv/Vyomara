/** One message in the conversation: text or rendered reply, pictures, "Go ahead" for a plan, and Undo. */
import { MessageContent } from '../../ui/markdown.tsx';
import { ReplyFeedback } from './ReplyFeedback.tsx';
import './chat.css';

export interface ChatMessage {
  readonly id: number | string;
  readonly role: 'user' | 'assistant';
  readonly content: string;
  readonly failed?: boolean;
  /** Pictures sent with a user message (data URLs, shown as thumbnails). */
  readonly images?: readonly string[];
  /** A reply written in plan mode: offers "Go ahead". */
  readonly plan?: boolean;
  /** The twin spoke first (spec §11 proactive message, through the capped gate). */
  readonly proactive?: boolean;
}

export function ChatMessageView(props: {
  readonly message: ChatMessage;
  /** The newest message (only it offers "Go ahead"). */
  readonly isLast: boolean;
  readonly requestPending: boolean;
  readonly onGoAhead: () => void;
  /** Present when this reply's file changes can be undone. */
  readonly undo: { readonly paths: readonly string[]; readonly busy: boolean; readonly onUndo: () => void } | undefined;
  /** Present on finished replies: 👍/👎 with an optional note. */
  readonly onRate?: (rating: 'up' | 'down', note?: string) => Promise<void>;
}) {
  const { message, undo } = props;
  return (
      <article
        className={`message message-${message.role}${message.failed ? ' message-failed' : ''}`}
          >
        <div className="message-avatar" aria-hidden="true">
          {message.role === 'user' ? 'Y' : 'V'}
        </div>
        <div className="message-content">
          {message.images && message.images.length > 0 && (
            <div className="message-images">
              {message.images.map((image, index) => <img key={index} src={image} alt={`Attached picture ${index + 1}`} />)}
            </div>
          )}
          {message.proactive && <p className="message-proactive-tag">Khud se · proactive</p>}
          {message.role === 'assistant' && !message.failed
            ? <MessageContent text={message.content} />
            : <p className="message-text">{message.content}</p>}
          {message.plan && !message.failed && props.isLast && !props.requestPending && (
            <div className="plan-actions">
              <button type="button" className="plan-go" onClick={props.onGoAhead}>
                <span aria-hidden="true">▶</span> Go ahead
              </button>
              <small>or type what to change in the plan</small>
            </div>
          )}
          {undo && !props.requestPending && (
            <button
              type="button"
              className="undo-button"
              onClick={undo.onUndo}
              disabled={undo.busy}
              title={undo.paths.map(path => path.split('/').at(-1) ?? path).join(', ')}
            >
              <span aria-hidden="true">↶</span> Undo these changes
              <small>{undo.paths.length} file{undo.paths.length === 1 ? '' : 's'} · or say “undo karo”</small>
            </button>
          )}
          {props.onRate && message.role === 'assistant' && !message.failed && !(props.isLast && props.requestPending) && (
            <ReplyFeedback onRate={props.onRate} />
          )}
        </div>
      </article>
  );
}
