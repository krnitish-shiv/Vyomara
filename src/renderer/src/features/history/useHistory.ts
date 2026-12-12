/** Opening, continuing, pinning, renaming and deleting saved conversations; the list stays fresh for the sidebar. */
import { useEffect } from 'react';
import type { DesktopUnfinishedTask } from '../../../../desktop/contracts.ts';
import { continuePrompt } from '../ledger/UnfinishedTasks.tsx';
import type { AppActions, AppCore } from '../../app/types.ts';

export function useHistory(app: AppCore) {
  const { sessionId, historyLoading, requestPending } = app.state;
  const {
    setMessages, setIncognito, setActivity, setSessionId, setHistoryOpen, setSessions, setHistoryLoading,
    setHistoryError, setHistoryNotice, setRequestError,
  } = app.set;
  const { promptInput } = app.refs;
  const submitPrompt: AppActions['submitPrompt'] = (...args) => app.actions.submitPrompt(...args);

  async function openSession(id: string): Promise<void> {
    setHistoryLoading(true);
    setHistoryError(undefined);
    try {
      const saved = await window.vyomara.loadSession(id);
      setSessionId(saved.sessionId);
      setIncognito(false);
      setMessages(saved.messages.map((message, index) => ({
        id: index,
        role: message.role,
        content: message.content,
      })));
      setActivity([]);
      setRequestError(undefined);
      setHistoryOpen(false);
      // Ready to continue: the next message is added to this same conversation.
      requestAnimationFrame(() => promptInput.current?.focus());
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'The saved session could not be opened.');
    } finally {
      setHistoryLoading(false);
    }
  }

  /** Continue a task an earlier run left unfinished: reopen its conversation and pick it up again. */
  async function continueTask(task: DesktopUnfinishedTask): Promise<void> {
    if (requestPending) return;
    if (task.sessionId) await openSession(task.sessionId);
    await submitPrompt(continuePrompt(task), false, task.sessionId ? { sessionId: task.sessionId } : {});
  }

  /** Delete conversations after the in-place confirmation (two clicks, no typing). */
  async function deleteSessions(ids: readonly string[]): Promise<void> {
    if (ids.length === 0 || historyLoading || requestPending) return;
    setHistoryLoading(true);
    setHistoryError(undefined);
    setHistoryNotice(undefined);
    try {
      for (const id of ids) await window.vyomara.deleteSession(id, 'DELETE');
      setSessions(await window.vyomara.listSessions());
      if (sessionId !== undefined && ids.includes(sessionId)) {
        setSessionId(undefined);
        setIncognito(false);
        setMessages([]);
        setActivity([]);
        setRequestError(undefined);
      }
      setHistoryNotice(ids.length === 1 ? 'Conversation deleted.' : `${ids.length} conversations deleted.`);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'The conversation could not be deleted.');
    } finally {
      setHistoryLoading(false);
    }
  }

  // The sidebar lists conversations: load them at start, after each request, and when the conversation changes.
  useEffect(() => {
    if (requestPending) return;
    let current = true;
    void window.vyomara.listSessions().then(list => { if (current) setSessions(list); }).catch(() => undefined);
    return () => { current = false; };
  }, [requestPending, sessionId]);

  async function pinSession(id: string, pinned: boolean): Promise<void> {
    try {
      setSessions(await window.vyomara.pinSession(id, pinned));
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'The conversation could not be pinned.');
    }
  }

  async function renameSession(id: string, title: string): Promise<void> {
    try {
      setSessions(await window.vyomara.renameSession(id, title));
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'The conversation could not be renamed.');
    }
  }

  Object.assign(app.actions, { openSession, continueTask, deleteSessions, pinSession, renameSession });
}
