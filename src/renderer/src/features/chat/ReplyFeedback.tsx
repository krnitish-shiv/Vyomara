import { useRef, useState } from 'react';

type Rating = 'up' | 'down';

/**
 * 👍/👎 under a reply (code-organisation §5.3). 👎 opens an optional note
 * ("Kya galat tha?"); every 👎 becomes an eval candidate. Rating again
 * replaces the earlier rating.
 */
export function ReplyFeedback({ onRate }: { readonly onRate: (rating: Rating, note?: string) => Promise<void> }) {
  const [rating, setRating] = useState<Rating>();
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<string>();
  const downButton = useRef<HTMLButtonElement>(null);
  /** Closing the note puts focus back on 👎, not on the page. */
  const closeNote = (): void => {
    // Move focus first, while the note is still there, so it never falls to the page.
    downButton.current?.focus();
    setNoteOpen(false);
  };

  async function rate(next: Rating, withNote?: string): Promise<void> {
    setRating(next);
    setStatus(undefined);
    try {
      await onRate(next, withNote);
      setStatus(next === 'up' ? 'Thanks!' : withNote ? 'Thanks, your note is saved. It helps the twins improve.' : undefined);
    } catch {
      setStatus('Feedback save nahi hua.');
    }
  }

  return (
    <div className="reply-feedback">
      <div className="reply-feedback-buttons" role="group" aria-label="Rate this reply">
        <button
          type="button"
          aria-pressed={rating === 'up'}
          aria-label="Good reply"
          title="Good reply"
          onClick={() => { setNoteOpen(false); void rate('up'); }}
        >👍</button>
        <button
          ref={downButton}
          type="button"
          aria-pressed={rating === 'down'}
          aria-label="Bad reply"
          title="Bad reply: tell us what was wrong"
          onClick={() => { setNoteOpen(true); void rate('down'); }}
        >👎</button>
        {status && <span className="reply-feedback-status" role="status">{status}</span>}
      </div>
      {noteOpen && (
        <form
          className="reply-feedback-note"
          onSubmit={event => {
            event.preventDefault();
            closeNote();
            void rate('down', note.trim() || undefined);
          }}
        >
          <input
            aria-label="What was wrong with this reply (optional)"
            placeholder="Kya galat tha? (optional)"
            value={note}
            maxLength={1000}
            autoFocus
            onChange={event => setNote(event.target.value)}
            onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); closeNote(); } }}
          />
          <button className="model-use" type="submit">Send</button>
        </form>
      )}
    </div>
  );
}
