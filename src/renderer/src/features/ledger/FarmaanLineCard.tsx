/**
 * "Line mein" in the Bahi-khata (ADR-0040): the farmaans waiting behind the
 * running one, with their place and a cancel button each. Cancelling here
 * takes only that farmaan out of line; the running task has its own Stop.
 */
import { useEffect, useState } from 'react';
import type { DesktopQueuedFarmaan } from '../../../../desktop/contracts.ts';

const MAX_TEXT = 120;

export function FarmaanLineCard() {
  const [waiting, setWaiting] = useState<readonly DesktopQueuedFarmaan[]>([]);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let mounted = true;
    void window.vyomara.listFarmaanLine().then(line => { if (mounted) setWaiting(line); }).catch(() => undefined);
    const unsubscribe = window.vyomara.onFarmaanLine(line => setWaiting(line));
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  async function cancel(id: string): Promise<void> {
    setError(undefined);
    try {
      setWaiting(await window.vyomara.cancelQueuedFarmaan(id));
    } catch {
      setError('Line se hataya nahi ja saka.');
    }
  }

  if (waiting.length === 0) return null;
  return (
    <section className="farmaan-line" aria-label="Farmaans waiting in line">
      <p className="farmaan-kicker">LINE MEIN · {waiting.length}</p>
      <ol className="farmaan-line-list">
        {waiting.map(item => (
          <li key={item.id} className="farmaan-line-item">
            <span className="farmaan-line-position" aria-label={`Number ${item.position} in line`}>{item.position}</span>
            <span className="farmaan-line-text">{item.prompt.length > MAX_TEXT ? `${item.prompt.slice(0, MAX_TEXT)}…` : item.prompt}</span>
            <button type="button" className="unfinished-dismiss" aria-label={`Cancel: ${item.prompt.slice(0, 60)}`} title="Line se hatao" onClick={() => void cancel(item.id)}>✕</button>
          </li>
        ))}
      </ol>
      {error && <p className="history-message history-error" role="alert">{error}</p>}
    </section>
  );
}
