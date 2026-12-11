/** Listeners registered once at mount: activity, approvals, plan, tool steps, speech recognition, the mini window's commands, and the first status reads. */
import { useEffect } from 'react';
import { activityLabel } from '../features/activity/activity.ts';
import { approvalQuestion } from '../../../voice/shared/wake.ts';
import { playEarcon } from '../ui/earcon.ts';
import type { AppCore } from './types.ts';

export function useDesktopEvents(app: AppCore) {
  const {
    setProvider, setProviderError, setFileOperationProposals, setActionProposals, setToolActivities, setPlan,
    setPipEnabledState, setActivity, setSpeechSetup, setVoiceListening, setVoiceStarting, setVoiceDownloading,
    setVoiceDownloadProgress, setVoiceTranscript, setVoiceError, setPersonaState, setLiveTurn,
  } = app.set;
  const {
    voiceSession, voiceListeningRef, askByVoice, handlePipCommand, handleHeard, startCapture, releaseCapture,
    greetOnLaunch, turn, activeChatRequestId, fileOperationReview, actionReview,
  } = app.refs;

  useEffect(() => {
    let mounted = true;
    void window.vyomara.getProviderStatus().then(status => {
      if (mounted) setProvider(status);
    }).catch(() => {
      if (mounted) setProviderError('Assistant configuration could not be loaded.');
    });
    const unsubscribe = window.vyomara.onActivity(event => {
      const label = activityLabel(event);
      if (label) setActivity(current => [...current, label].slice(-12));
    });
    const unsubscribeFileOperations = window.vyomara.onFileOperationProposal(proposal => {
      setFileOperationProposals(current =>
        current.some(item => item.id === proposal.id) ? current : [...current, proposal]);
      requestAnimationFrame(() => fileOperationReview.current?.scrollIntoView({ block: 'nearest' }));
      askByVoice.current?.(
        approvalQuestion({ kind: 'file', operation: proposal.operation, path: proposal.path }),
        proposal.operation === 'delete' ? 'delete' : 'other',
      );
    });
    const unsubscribeActions = window.vyomara.onActionProposal(proposal => {
      setActionProposals(current =>
        current.some(item => item.id === proposal.id) ? current : [...current, proposal]);
      requestAnimationFrame(() => actionReview.current?.scrollIntoView({ block: 'nearest' }));
      askByVoice.current?.(approvalQuestion(proposal), 'other');
    });
    const unsubscribePip = window.vyomara.onPipCommand(command => handlePipCommand.current?.(command));
    const unsubscribePlan = window.vyomara.onPlan(update => {
      if (activeChatRequestId.current === update.requestId) setPlan(update.steps);
    });
    const unsubscribeToolActivity = window.vyomara.onToolActivity(activity => {
      if (activity.toolId === 'update_plan') return;
      if (activeChatRequestId.current !== activity.requestId) return;
      setToolActivities(current => {
        const index = current.findIndex(item => item.id === activity.id);
        if (index === -1) return [...current, activity].slice(-60);
        const next = [...current];
        next[index] = activity;
        return next;
      });
    });
    const unsubscribeSpeech = window.vyomara.onSpeechRecognition(event => {
      if (event.type === 'partial') setVoiceTranscript(event.transcript);
      if (event.type === 'model-progress' && event.total > 0) {
        setVoiceDownloadProgress(Math.min(100, Math.round(event.received / event.total * 100)));
      }
      if (event.type === 'model-ready') {
        setSpeechSetup(current => current ? { ...current, modelReady: true } : current);
        setVoiceDownloading(false);
        setVoiceDownloadProgress(undefined);
      }
      if (event.type === 'listening') {
        setVoiceStarting(false);
        setVoiceListening(true);
        voiceListeningRef.current = true;
        // Pressing the orb opens a conversation: everything said is for Vyom.
        voiceSession.current.setOpen(true);
        turn.current.reset();
        void playEarcon('start').then(() => startCapture.current?.());
      }
      if (event.type === 'stopped' || event.type === 'error') {
        const wasListening = voiceListeningRef.current;
        voiceListeningRef.current = false;
        voiceSession.current.setOpen(false);
        turn.current.reset();
        setVoiceTranscript('');
        setLiveTurn('');
        releaseCapture.current?.();
        if (wasListening) void playEarcon('end');
      }
      if (event.type === 'stopped') {
        setVoiceStarting(false);
        setVoiceListening(false);
      }
      if (event.type === 'error') {
        setVoiceStarting(false);
        setVoiceListening(false);
        setVoiceDownloading(false);
        setVoiceError(event.message);
      }
      if (event.type === 'command') handleHeard.current?.(event.transcript);
    });
    void window.vyomara.getPipEnabled().then(enabled => {
      if (mounted) setPipEnabledState(enabled);
    }).catch(() => undefined);
    void window.vyomara.getPersona().then(id => {
      if (!mounted) return;
      setPersonaState(id);
      // Opening on the welcome screen: the assistant introduces itself once per launch.
      setTimeout(() => greetOnLaunch.current?.(id), 700);
    }).catch(() => undefined);
    void window.vyomara.getSpeechSetupStatus().then(status => {
      if (!mounted) return;
      setSpeechSetup(status);
      if (status.listeningEnabled && status.modelReady && status.runtimeAvailable) {
        setVoiceStarting(true);
        void window.vyomara.setSpeechListening(true).then(setSpeechSetup).catch(error => {
          setVoiceStarting(false);
          setVoiceError(error instanceof Error ? error.message : 'Voice listening could not start.');
        });
      }
    }).catch(error => {
      if (mounted) setVoiceError(error instanceof Error ? error.message : 'Voice setup could not be loaded.');
    });
    return () => {
      mounted = false;
      unsubscribe();
      unsubscribeFileOperations();
      unsubscribeActions();
      unsubscribeToolActivity();
      unsubscribePlan();
      unsubscribePip();
      unsubscribeSpeech();
    };
  }, []);
}
