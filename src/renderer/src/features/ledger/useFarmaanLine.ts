/**
 * The farmaan line in the renderer (ADR-0040, "kai kaam, queue"). Main owns
 * the line (order, cap, ledger rows); this hook mirrors it, puts a farmaan in
 * line while one runs, and starts the head once nothing runs. Only the head
 * may start, and main checks that again.
 */
import { useEffect, useRef, useState } from 'react';
import type { DesktopQueuedFarmaan, DesktopQueueRequest } from '../../../../desktop/contracts.ts';

export interface FarmaanLineState {
  readonly waiting: readonly DesktopQueuedFarmaan[];
  /** Joins the line; resolves to an error message the owner can act on, or undefined. */
  add(request: DesktopQueueRequest): Promise<string | undefined>;
}

/** `dispatch` starts a queued farmaan (App's submit); it is read fresh on every render. */
export function useFarmaanLine(busy: boolean, dispatch: (farmaan: DesktopQueuedFarmaan) => Promise<void>): FarmaanLineState {
  const [waiting, setWaiting] = useState<readonly DesktopQueuedFarmaan[]>([]);
  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;
  const started = useRef<string | undefined>(undefined);

  useEffect(() => {
    let mounted = true;
    void window.vyomara.listFarmaanLine().then(line => { if (mounted) setWaiting(line); }).catch(() => undefined);
    const unsubscribe = window.vyomara.onFarmaanLine(line => setWaiting(line));
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const head = waiting[0];
    if (busy || !head || started.current === head.id) return;
    started.current = head.id;
    void dispatchRef.current(head)
      .catch(() => undefined)
      .then(async () => {
        // Still in line after its turn means it could not start: take it out rather than block the rest.
        const line = await window.vyomara.listFarmaanLine();
        if (line.some(item => item.id === head.id)) setWaiting(await window.vyomara.cancelQueuedFarmaan(head.id));
      })
      .catch(() => undefined);
  }, [busy, waiting]);

  return {
    waiting,
    async add(request) {
      try {
        setWaiting(await window.vyomara.queueFarmaan(request));
        return undefined;
      } catch (error) {
        return error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/u, '') : 'The farmaan could not join the line.';
      }
    },
  };
}
