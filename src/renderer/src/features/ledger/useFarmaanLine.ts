/**
 * The farmaan line in the renderer (ADR-0040, "kai kaam, queue"). Main owns
 * the line (order, cap, ledger rows); this hook mirrors it into the store,
 * defines `queueFarmaan`, and starts the head once nothing runs. Only the
 * head may start, and main checks that again.
 */
import { useEffect, useRef } from 'react';
import type { AppActions, AppCore } from '../../app/types.ts';

export function useFarmaanLine(app: AppCore): void {
  const { requestPending, farmaanLine } = app.state;
  const { setFarmaanLine } = app.set;
  const started = useRef<string | undefined>(undefined);

  useEffect(() => {
    let mounted = true;
    void window.vyomara.listFarmaanLine().then(line => { if (mounted) setFarmaanLine(line); }).catch(() => undefined);
    const unsubscribe = window.vyomara.onFarmaanLine(line => setFarmaanLine(line));
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const head = farmaanLine[0];
    if (requestPending || !head || started.current === head.id) return;
    started.current = head.id;
    void app.actions.submitPrompt(head.prompt, head.voice === true, { queued: head, ...(head.planOnly ? { planOnly: true } : {}) })
      .catch(() => undefined)
      .then(async () => {
        // Still in line after its turn means it could not start: take it out rather than block the rest.
        const line = await window.vyomara.listFarmaanLine();
        if (line.some(item => item.id === head.id)) setFarmaanLine(await window.vyomara.cancelQueuedFarmaan(head.id));
      })
      .catch(() => undefined);
  }, [requestPending, farmaanLine]);

  const queueFarmaan: AppActions['queueFarmaan'] = async request => {
    try {
      setFarmaanLine(await window.vyomara.queueFarmaan(request));
      return undefined;
    } catch (error) {
      return error instanceof Error
        ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/u, '')
        : 'The farmaan could not join the line.';
    }
  };

  Object.assign(app.actions, { queueFarmaan });
}
