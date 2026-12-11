/** The mini window (PiP) bridge: its commands act like the main window's buttons, and the state it shows is published on every change. */
import { useEffect } from 'react';
import type { DesktopPipState } from '../../../../desktop/contracts.ts';
import { approvalQuestion, speechText } from '../../../../voice/shared/wake.ts';
import { PERSONAS } from '../../../../core/persona.ts';
import type { AppActions, AppCore } from '../../app/types.ts';

export function usePipBridge(app: AppCore) {
  const {
    messages, fileOperationProposals, actionProposals, toolActivities, plan, requestPending, speechSetup,
    voiceListening, dictation, pipDraft, voiceStarting, voiceTranscript, voiceHearing, vyomSpeaking, persona,
  } = app.state;
  const { setPipEnabledState } = app.set;
  const { voiceSession, handlePipCommand, dictationRef } = app.refs;
  const submitPrompt: AppActions['submitPrompt'] = (...args) => app.actions.submitPrompt(...args);
  const cancel: AppActions['cancel'] = (...args) => app.actions.cancel(...args);
  const startDictation: AppActions['startDictation'] = (...args) => app.actions.startDictation(...args);
  const stopDictation: AppActions['stopDictation'] = (...args) => app.actions.stopDictation(...args);
  const toggleVoiceListening: AppActions['toggleVoiceListening'] = (...args) => app.actions.toggleVoiceListening(...args);
  const approveFileOperation: AppActions['approveFileOperation'] = (...args) => app.actions.approveFileOperation(...args);
  const rejectFileOperation: AppActions['rejectFileOperation'] = (...args) => app.actions.rejectFileOperation(...args);
  const decideAction: AppActions['decideAction'] = (...args) => app.actions.decideAction(...args);

  async function changePipEnabled(enabled: boolean): Promise<void> {
    setPipEnabledState(enabled);
    try {
      setPipEnabledState(await window.vyomara.setPipEnabled(enabled));
    } catch {
      setPipEnabledState(!enabled);
    }
  }

  // Commands from the mini window (PiP) act exactly like the main window's buttons.
  handlePipCommand.current = command => {
    switch (command.type) {
      case 'toggle-listening':
        if (speechSetup?.modelReady) void toggleVoiceListening();
        break;
      case 'stop':
        void cancel();
        break;
      case 'dictation':
        if (command.recording) void startDictation('pip');
        else if (dictationRef.current === 'pip') void stopDictation();
        break;
      case 'submit':
        if (dictationRef.current === 'pip') void stopDictation();
        void submitPrompt(command.text);
        break;
      case 'approve':
      case 'reject': {
        const approve = command.type === 'approve';
        voiceSession.current.clearApproval();
        const file = fileOperationProposals.find(item => item.id === command.id);
        if (file) {
          if (file.operation === 'delete') return; // needs the typed DELETE in this window
          void (approve ? approveFileOperation(file) : rejectFileOperation(file));
          return;
        }
        const action = actionProposals.find(item => item.id === command.id);
        if (action) void decideAction(action, approve);
        break;
      }
      default:
        break;
    }
  };

  const assistantName = PERSONAS[persona].name;
  const runningActivity = [...toolActivities].reverse().find(item => item.status === 'running');
  const lastReply = [...messages].reverse().find(message => message.role === 'assistant' && !message.failed)?.content;
  const pipFile = fileOperationProposals[0];
  const pipAction = actionProposals[0];
  const pipState: DesktopPipState = {
    listening: voiceListening,
    voiceReady: speechSetup?.modelReady === true && speechSetup.runtimeAvailable,
    busy: requestPending,
    speaking: vyomSpeaking,
    assistantName,
    status: pipFile || pipAction
      ? 'Waiting for your answer'
      : vyomSpeaking
        ? `${assistantName} is speaking · tap the orb to interrupt`
      : requestPending
        ? runningActivity ? `${runningActivity.label}…` : 'Thinking…'
        : dictation === 'pip'
          ? 'Recording… tap ■ to stop'
        : voiceStarting
          ? 'Starting microphone…'
          : voiceHearing
            ? 'Listening…'
            : voiceListening
            ? 'Listening… speak when ready'
            : speechSetup?.modelReady ? 'Listening off · ⌥Space to talk' : 'Voice not set up',
    dictation: { recording: dictation === 'pip', text: pipDraft.text, seq: pipDraft.seq },
    ...(voiceTranscript && dictation !== 'pip' ? { heard: voiceTranscript } : {}),
    ...(lastReply ? { reply: speechText(lastReply, 160) } : {}),
    ...(plan.length > 0 ? { plan: { done: plan.filter(step => step.status === 'done').length, total: plan.length } } : {}),
    ...(pipFile
      ? { approval: { id: pipFile.id, question: approvalQuestion({ kind: 'file', operation: pipFile.operation, path: pipFile.path }), needsMainWindow: pipFile.operation === 'delete' } }
      : pipAction
        ? { approval: { id: pipAction.id, question: approvalQuestion(pipAction), needsMainWindow: false } }
        : {}),
  };
  const pipStateJson = JSON.stringify(pipState);
  useEffect(() => {
    window.vyomara.publishPipState(JSON.parse(pipStateJson) as DesktopPipState);
  }, [pipStateJson]);

  Object.assign(app.actions, { changePipEnabled });
}
