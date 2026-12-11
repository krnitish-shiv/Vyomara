/** The conversation: sending a request, streamed text, pictures, undo, Stop, a new conversation, and the message list's scrolling. */
import { useEffect } from 'react';
import type { FormEvent } from 'react';
import { readImage, MAX_ATTACHMENTS, type Attachment } from '../composer/attachments.ts';
import { isUndoRequest, speechText } from '../../../../voice/shared/wake.ts';
import { PERSONAS } from '../../../../core/persona.ts';
import type { AppActions, AppCore } from '../../app/types.ts';
import type { DesktopQueuedFarmaan } from '../../../../desktop/contracts.ts';

export function useChat(app: AppCore) {
  const {
    messages, attachments, planMode, incognito, undoing, sessionId, prompt, composerFocusRequest,
    requestPending, persona, farmaanLine,
  } = app.state;
  const {
    setMessages, setAttachments, setPlanMode, setIncognito, setUndoStatus, setUndoing,
    setFileOperationProposals, setActionProposals, setToolActivities, setPlan, setFileOperationConfirmations,
    setActionPendingId, setActivity, setSessionId, setHistoryOpen, setPrompt, setComposerFocusRequest,
    setRequestPending, setSentPrompt, setFarmaan, setRequestError, setPersonaState, setShowJumpToLatest,
  } = app.set;
  const {
    personaRef, dictationRef, currentVoiceRequest, activeChatRequestId, submitVoicePrompt, messageList,
    followLatest, promptInput, shouldRestoreComposerFocus,
  } = app.refs;
  const stopDictation: AppActions['stopDictation'] = (...args) => app.actions.stopDictation(...args);
  const speak: AppActions['speak'] = (...args) => app.actions.speak(...args);

  const assistantName = PERSONAS[persona].name;

  // Spec §11: a twin spoke first (already through the capped proactive gate in main).
  useEffect(() => window.vyomara.onProactive(message => {
    setMessages(current => [...current, { id: `proactive-${Date.now()}`, role: 'assistant', content: `**${message.title}**\n\n${message.text}`, proactive: true }]);
  }), []);

  useEffect(() => {
    const list = messageList.current;
    if (!list || !followLatest.current) return;
    list.scrollTo({
      top: list.scrollHeight,
      behavior: requestPending || window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  }, [messages, requestPending]);

  useEffect(() => window.vyomara.onChatText(({ requestId, text }) => {
    if (activeChatRequestId.current !== requestId) return;
    setMessages(current => {
      const existing = current.some(message => message.id === requestId);
      return existing
        ? current.map(message => message.id === requestId
          ? { ...message, content: message.content + text }
          : message)
        : [...current, { id: requestId, role: 'assistant', content: text }];
    });
  }), []);

  useEffect(() => {
    const input = promptInput.current;
    if (!input) return;
    const maxHeight = Math.round(window.innerHeight * 0.28);
    input.style.height = '36px';
    const contentHeight = input.scrollHeight;
    input.style.height = `${Math.min(Math.max(contentHeight, 36), maxHeight)}px`;
    input.style.overflowY = contentHeight > maxHeight ? 'auto' : 'hidden';
  }, [prompt]);

  useEffect(() => {
    if (requestPending || !shouldRestoreComposerFocus.current) return;
    shouldRestoreComposerFocus.current = false;
    promptInput.current?.focus();
  }, [composerFocusRequest, requestPending]);

  async function addAttachments(files: readonly File[]): Promise<void> {
    const room = MAX_ATTACHMENTS - attachments.length;
    if (room <= 0) {
      setRequestError(`Up to ${MAX_ATTACHMENTS} pictures can be attached to one message.`);
      return;
    }
    try {
      const added = await Promise.all(files.slice(0, room).map(readImage));
      setAttachments(current => [...current, ...added].slice(0, MAX_ATTACHMENTS));
      setRequestError(undefined);
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'The picture could not be attached.');
    }
  }

  async function submitPrompt(value: string, speakResponse = false, options: { readonly planOnly?: boolean; readonly images?: readonly Attachment[]; readonly sessionId?: string; readonly queued?: DesktopQueuedFarmaan } = {}): Promise<void> {
    const sentImages = options.images ?? [];
    const trimmed = value.trim() || (sentImages.length > 0 ? 'Look at the attached picture.' : '');
    if (!trimmed) return;
    // ADR-0040: while a farmaan runs (or others wait), a new one joins the line instead of being dropped.
    if (!options.queued && (requestPending || farmaanLine.length > 0)) {
      if (sentImages.length > 0 || isUndoRequest(trimmed)) {
        setRequestError('Pehle chal raha kaam khatam hone dijiye; tasveer aur undo line mein nahi lagte.');
        return;
      }
      const error = await app.actions.queueFarmaan({
        prompt: trimmed,
        ...(speakResponse ? { voice: true } : {}),
        ...(options.planOnly ? { planOnly: true } : {}),
        ...(incognito ? { incognito: true } : {}),
      });
      if (error) setRequestError(error);
      else {
        setPrompt('');
        setRequestError(undefined);
      }
      return;
    }
    const planOnly = options.planOnly === true;
    const targetSession = options.sessionId ?? sessionId;
    // A farmaan from the line starts on its own: the owner's draft in the box stays.
    if (!options.queued) {
      setPrompt('');
      setAttachments([]);
      if (planOnly) setPlanMode(false);
    }
    setRequestError(undefined);
    // Sending a message returns to the latest reply.
    followLatest.current = true;
    setShowJumpToLatest(false);
    setMessages(current => [...current, {
      id: Date.now(),
      role: 'user',
      content: planOnly ? `${trimmed}\n\n(Plan first)` : trimmed,
      ...(sentImages.length > 0 ? { images: sentImages.map(image => image.dataUrl) } : {}),
    }]);

    // "undo karo": the app puts back the last changes itself; the model is not asked.
    if (isUndoRequest(trimmed)) {
      await undoLastChange(speakResponse);
      return;
    }

    setRequestPending(true);
    setSentPrompt(trimmed);
    setFarmaan({ text: trimmed, startedAt: Date.now() });
    currentVoiceRequest.current = speakResponse;
    setToolActivities([]);
    setPlan([]);
    const requestId = crypto.randomUUID();
    activeChatRequestId.current = requestId;
    try {
      const result = await window.vyomara.sendMessage({
        prompt: trimmed,
        requestId,
        ...(targetSession ? { sessionId: targetSession } : {}),
        ...(speakResponse ? { voice: true } : {}),
        ...(planOnly ? { planOnly: true } : {}),
        ...(incognito ? { incognito: true } : {}),
        ...(sentImages.length > 0 ? { images: sentImages.map(image => image.base64) } : {}),
        ...(options.queued ? { queuedTaskId: options.queued.id } : {}),
      });
      setSessionId(result.sessionId);
      // "Vyomara, …": the twin called by name answered; show them, quietly (main already made them active).
      if (result.answeredBy && result.answeredBy !== personaRef.current) {
        personaRef.current = result.answeredBy;
        setPersonaState(result.answeredBy);
      }
      setMessages(current => current.some(message => message.id === requestId)
        ? current.map(message => message.id === requestId
          ? { ...message, content: result.response, ...(planOnly ? { plan: true } : {}) }
          : message)
        : [...current, {
          id: requestId,
          role: 'assistant',
          content: result.response,
          ...(planOnly ? { plan: true } : {}),
        }]);
      // Voice replies were already read aloud while they were written (live speech).
      if (speakResponse && !result.spokenLive) speak(speechText(result.response));
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : 'Request failed safely. No success is implied.';
      setRequestError(message);
      setMessages(current => current.some(item => item.id === requestId)
        ? current.map(item => item.id === requestId
          ? { ...item, content: message, failed: true }
          : item)
        : [...current, {
          id: requestId,
          role: 'assistant',
          content: message,
          failed: true,
        }]);
      setFileOperationProposals([]);
      setFileOperationConfirmations({});
    } finally {
      if (activeChatRequestId.current === requestId) activeChatRequestId.current = undefined;
      setActionProposals([]);
      setActionPendingId(undefined);
      setRequestPending(false);
      setSentPrompt(undefined);
      setFarmaan(current => (current ? { ...current, endedAt: Date.now() } : current));
      void refreshUndoStatus();
    }

  }

  submitVoicePrompt.current = submitPrompt;

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (dictationRef.current) await stopDictation();
    const trimmed = prompt.trim() || (attachments.length > 0 ? 'picture' : '');
    const restoreFocus = Boolean(trimmed);
    shouldRestoreComposerFocus.current = restoreFocus;
    setComposerFocusRequest(current => current + 1);
    await submitPrompt(prompt, false, { planOnly: planMode, images: attachments });
    if (restoreFocus) {
      shouldRestoreComposerFocus.current = false;
      window.requestAnimationFrame(() => promptInput.current?.focus());
    }
  }

  async function refreshUndoStatus(): Promise<void> {
    try {
      setUndoStatus(await window.vyomara.getUndoStatus());
    } catch {
      setUndoStatus({ available: false, paths: [] });
    }
  }

  /** Put back the last request's file changes and say what happened. */
  async function undoLastChange(speakResponse = false): Promise<void> {
    if (undoing || requestPending) return;
    setUndoing(true);
    const name = (path: string): string => path.split('/').at(-1) ?? path;
    let reply: string;
    let spoken: string;
    try {
      const result = await window.vyomara.undoLastChange();
      if (result.restored.length === 0 && result.skipped.length === 0) {
        reply = 'There are no changes to undo.';
        spoken = 'Wapas karne ke liye koi badlaav nahi hai.';
      } else {
        const lines = [
          ...(result.restored.length > 0 ? [`↶ Undid the last changes: ${result.restored.map(path => `\`${name(path)}\``).join(', ')}.`] : []),
          ...(result.movedToTrash.length > 0 ? [`New files ${assistantName} had created are in the Trash: ${result.movedToTrash.map(path => `\`${name(path)}\``).join(', ')}.`] : []),
          ...result.skipped.map(item => `- Left \`${name(item.path)}\` alone: ${item.reason}.`),
        ];
        reply = lines.join('\n\n');
        spoken = result.restored.length > 0
          ? `Theek hai, pichhle badlaav wapas kar diye.${result.skipped.length > 0 ? ' Kuch files nahi badli, screen par dekhiye.' : ''}`
          : 'Ye files baad mein badli gayi thi, isliye wapas nahi ki. Screen par dekhiye.';
      }
    } catch (error) {
      reply = error instanceof Error ? error.message : 'The changes could not be undone.';
      spoken = 'Badlaav wapas nahi ho paaye.';
    } finally {
      setUndoing(false);
    }
    setMessages(current => [...current, { id: `undo-${Date.now()}`, role: 'assistant', content: reply }]);
    if (speakResponse) void speak(spoken);
    void refreshUndoStatus();
  }

  async function cancel(): Promise<void> {
    await window.vyomara.cancelRequest();
  }

  function startNewChat(): void {
    if (requestPending) return;
    setSessionId(undefined);
    setIncognito(false);
    setMessages([]);
    setPrompt('');
    setActivity([]);
    setRequestError(undefined);
    setFileOperationProposals([]);
    setActionProposals([]);
    setToolActivities([]);
    setPlan([]);
    setFileOperationConfirmations({});
    setActionPendingId(undefined);
    setHistoryOpen(false);
  }

  Object.assign(app.actions, { addAttachments, submitPrompt, submit, refreshUndoStatus, undoLastChange, cancel, startNewChat });
}
