import type { DesktopMemory } from '../../../../desktop/contracts.ts';
import { diaryDate, diaryFor, TWIN_NAME, type Twin } from './yaad-khana.ts';

/**
 * One twin's diary inside Yaad-khana (spec §4.5, §11): the nightly entries the
 * twin wrote from what it may know. The owner can read each entry, hide it
 * (folded away here, and no twin recalls it) or show it again, and forget it.
 */
export function DiaryView({
  twin,
  memories,
  busy,
  onHide,
  onForget,
}: {
  readonly twin: Twin;
  readonly memories: readonly DesktopMemory[];
  readonly busy: boolean;
  readonly onHide: (id: string, hidden: boolean) => void;
  readonly onForget: (id: string) => void;
}) {
  const entries = diaryFor(twin, memories);
  if (entries.length === 0) {
    return (
      <p className="history-message diary-empty">
        {TWIN_NAME[twin]} has no diary entries yet. Each night, when the Mac is idle, {TWIN_NAME[twin]} writes a few lines about the day from what {twin === 'vyom' ? 'he' : 'she'} may know.
      </p>
    );
  }
  return (
    <ul className="permission-list diary-list" aria-label={`${TWIN_NAME[twin]}’s diary`}>
      {entries.map(entry => {
        const date = diaryDate(entry);
        return (
          <li key={entry.id} className={`permission-row memory-row diary-entry${entry.hidden ? ' diary-hidden' : ''}`}>
            <p className="history-review-title diary-date">{date}</p>
            {entry.hidden ? (
              <p className="diary-folded">Hidden entry. No twin recalls it.</p>
            ) : (
              <p className="diary-text">{entry.text}</p>
            )}
            <div className="memory-row-actions">
              <button
                className="history-delete"
                type="button"
                disabled={busy}
                aria-pressed={entry.hidden === true}
                aria-label={`${entry.hidden ? 'Show' : 'Hide'} diary entry: ${date}`}
                onClick={() => onHide(entry.id, entry.hidden !== true)}
              >
                {entry.hidden ? 'Show' : 'Hide'}
              </button>
              <button
                className="history-delete"
                type="button"
                disabled={busy}
                aria-label={`Forget diary entry: ${date}`}
                onClick={() => onForget(entry.id)}
              >
                Forget
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
