/** Voice in and out: listening, the spoken turn, dictation, speaking replies, interrupting, spoken approvals and voice commands. */
import { useEffect } from 'react';
import { isGoodbye, isLikelyNoise } from '../../../../voice/shared/wake.ts';
import { joinWavs } from '../../../../voice/shared/phrase-detector.ts';
import { playEarcon } from '../../ui/earcon.ts';
import { appendVoiceDraft } from './voice-dictation.ts';
import type { AppActions, AppCore } from '../../app/types.ts';

/** The speech server accepts up to 16 s of audio per request (MAX_UTTERANCE_BYTES). */
const MAX_TURN_WAV_BYTES = 44 + 16_000 * 2 * 16;
/** The microphone stays muted this long after the twin stops, so the room's echo is not heard. */
const SPEECH_TAIL_MS = 600;

export function useVoice(app: AppCore) {
  const {
    requestPending, speechSetup, voiceListening, voiceStarting, voiceDownloading, voiceTranscript,
    voiceHearing, vyomSpeaking,
  } = app.state;
  const {
    setFileOperationProposals, setPrompt, setRequestError, setSpeechSetup, setVoiceListening, setDictation,
    setPipDraft, setVoiceStarting, setVoiceDownloading, setVoiceDownloadProgress, setVoiceTranscript,
    setVoiceError, setSpeechError, setVoiceHearing, setVyomSpeaking, setLiveTurn,
  } = app.set;
  const {
    queuedVoiceCommands, voiceSession, lastVoiceQuestion, voiceListeningRef, pendingFileProposals,
    pendingActionProposals, handleVoiceCommand, askByVoice, voiceCapture, handleHeard, startCapture,
    releaseCapture, greetingRun, speakingRef, speechPlayer, interruptSpeakingRef, speechDone, handleTurn,
    turn, dictationRef, pendingTranscriptions, currentVoiceRequest, currentRequestPending, promptInput,
  } = app.refs;
  const submitPrompt: AppActions['submitPrompt'] = (...args) => app.actions.submitPrompt(...args);
  const cancel: AppActions['cancel'] = (...args) => app.actions.cancel(...args);
  const switchTwinQuietly: AppActions['switchTwinQuietly'] = (...args) => app.actions.switchTwinQuietly(...args);
  const decideAction: AppActions['decideAction'] = (...args) => app.actions.decideAction(...args);

  // Function declarations are hoisted: always call this render's interruptSpeaking.
  interruptSpeakingRef.current = interruptSpeaking;
  currentRequestPending.current = requestPending;

  // The twin's voice plays in this window, so the echo canceller hears it and
  // the user can interrupt by talking over it (barge-in).
  useEffect(() => {
    const stopPlay = window.vyomara.onAudioPlay(({ id, bytes }) => {
      speechPlayer.current.play(id, bytes, status => window.vyomara.audioDone(id, status));
    });
    const stopStop = window.vyomara.onAudioStop(({ id }) => speechPlayer.current.stop(id));
    return () => {
      stopPlay();
      stopStop();
      speechPlayer.current.stop();
    };
  }, []);

  // The main process reads voice replies aloud clause by clause while they are written.
  useEffect(() => {
    let finishLive: (() => void) | undefined;
    return window.vyomara.onLiveSpeech(({ speaking }) => {
      if (speaking) {
        // Do not record Vyom's own voice as a command.
        voiceCapture.current.setMuted(true);
        turn.current.reset();
        setLiveTurn('');
        setVoiceHearing(false);
        speakingRef.current = true;
        setVyomSpeaking(true);
        speechDone.current = new Promise<void>(resolve => { finishLive = resolve; });
        return;
      }
      if (!speakingRef.current) return;
      speakingRef.current = false;
      setVyomSpeaking(false);
      setVoiceTranscript('');
      void voiceSession.current.extend();
      finishLive?.();
      finishLive = undefined;
      setTimeout(() => {
        if (!speakingRef.current) voiceCapture.current.setMuted(false);
      }, SPEECH_TAIL_MS);
    });
  }, []);

  // An open conversation ends by itself after two quiet minutes, so the
  // microphone is not left hearing everything in the room.
  useEffect(() => {
    if (!voiceListening || voiceHearing || vyomSpeaking || requestPending) return;
    const timer = setTimeout(() => {
      if (voiceListeningRef.current && !speakingRef.current && !turn.current.active) void toggleVoiceListening();
    }, 120_000);
    return () => clearTimeout(timer);
  }, [voiceListening, voiceHearing, vyomSpeaking, requestPending, voiceTranscript]);

  useEffect(() => {
    if (
      requestPending ||
      queuedVoiceCommands.current.length === 0
    ) return;
    const transcript = queuedVoiceCommands.current.shift();
    if (!transcript) return;
    void submitPrompt(transcript, true);
  }, [requestPending]);

  // Keep refs in sync for listeners registered once at mount.
  voiceListeningRef.current = voiceListening;

  handleHeard.current = transcript => {
    setVoiceTranscript(transcript);
    handleVoiceCommand.current?.(transcript);
  };

  /** Send a recorded phrase to the dictation box in use, or treat it as a hands-free command. */
  function routePhrase(wav: Uint8Array): void {
    const target = dictationRef.current;
    // In conversation, phrases are collected into one turn (see handleTurn).
    const fillTurn = target ? undefined : turn.current.addPhrase(wav);
    if (!target && !turn.current.text) setVoiceTranscript('…');
    const job = window.vyomara.transcribeSpeech(wav)
      .then(text => {
        const heard = text && !isLikelyNoise(text) ? text : undefined;
        // "bas" ends the conversation at once, even if room noise follows it.
        if (fillTurn && heard && voiceSession.current.open && !voiceSession.current.awaitingApproval &&
          !currentRequestPending.current && isGoodbye(heard)) {
          turn.current.reset();
          handleHeard.current?.(heard);
          return;
        }
        if (fillTurn) {
          fillTurn(heard);
          setVoiceTranscript(turn.current.text);
          setLiveTurn(turn.current.text);
          return;
        }
        if (!heard) return;
        if (target === 'main') setPrompt(current => appendVoiceDraft(current.trimEnd(), heard));
        else if (target === 'pip') setPipDraft(current => ({ text: appendVoiceDraft(current.text, heard), seq: current.seq + 1 }));
      })
      .catch(error => {
        fillTurn?.(undefined);
        setVoiceError(error instanceof Error ? error.message : 'The phrase could not be transcribed.');
      })
      .finally(() => pendingTranscriptions.current.delete(job));
    pendingTranscriptions.current.add(job);
  }

  /** The speaker finished a turn in conversation: decide what it means. */
  handleTurn.current = (text, audio) => {
    setLiveTurn('');
    setVoiceTranscript(text);
    // A turn spoken in several pieces is transcribed again as one recording:
    // whisper hears the whole sentence, which fixes words cut at the pauses.
    const whole = audio.length > 1 ? joinWavs(audio, 16_000, 200, MAX_TURN_WAV_BYTES) : undefined;
    if (!whole) {
      handleHeard.current?.(text);
      return;
    }
    void window.vyomara.transcribeSpeech(whole)
      .then(full => (full && !isLikelyNoise(full) ? full : text), () => text)
      .then(final => {
        setVoiceTranscript(final);
        handleHeard.current?.(final);
      });
  };

  startCapture.current = () => voiceCapture.current.start({
    onSpeech: speaking => {
      setVoiceHearing(speaking);
      if (dictationRef.current) return;
      if (speaking) turn.current.speechStarted();
      else turn.current.speechEnded();
    },
    onPhrase: routePhrase,
    onError: message => setVoiceError(message),
  });

  releaseCapture.current = () => {
    if (voiceListeningRef.current || dictationRef.current) return;
    voiceCapture.current.stop();
    setVoiceHearing(false);
  };

  /** Tap-to-dictate: record into a message box until tapped again. Never sends by itself. */
  async function startDictation(target: 'main' | 'pip'): Promise<void> {
    if (dictationRef.current) return;
    if (!speechSetup?.modelReady || !speechSetup.runtimeAvailable) {
      setVoiceError('Set up voice first: Models panel → Voice.');
      return;
    }
    setVoiceError(undefined);
    dictationRef.current = target;
    setDictation(target);
    if (target === 'pip') setPipDraft(current => ({ text: '', seq: current.seq + 1 }));
    voiceCapture.current.setMuted(false);
    try {
      await window.vyomara.setDictation(true);
      await startCapture.current?.();
    } catch (error) {
      dictationRef.current = undefined;
      setDictation(undefined);
      releaseCapture.current?.();
      setVoiceError(error instanceof Error ? error.message : 'Dictation could not start.');
    }
  }

  async function stopDictation(): Promise<void> {
    const target = dictationRef.current;
    if (!target) return;
    setDictation(undefined);
    // The last ~0.4 s of speech is still in the microphone pipeline when people
    // tap stop right after speaking; keep recording briefly so it is not cut off.
    await new Promise(resolve => setTimeout(resolve, 450));
    const rest = voiceCapture.current.flush();
    if (rest) routePhrase(rest);
    dictationRef.current = undefined;
    setVoiceHearing(false);
    releaseCapture.current?.();
    await Promise.allSettled([...pendingTranscriptions.current]);
    await window.vyomara.setDictation(false).catch(() => undefined);
    if (!voiceListeningRef.current) promptInput.current?.focus();
  }

  function speak(text: string): Promise<void> {
    if (!text) return Promise.resolve();
    // Do not record Vyom's own voice as a command.
    voiceCapture.current.setMuted(true);
    turn.current.reset();
    setLiveTurn('');
    setVoiceHearing(false);
    speakingRef.current = true;
    setVyomSpeaking(true);
    const done = window.vyomara.speakText(text)
      .then(() => voiceSession.current.extend())
      .catch(error => {
        // Interrupted on purpose (orb pressed) is not an error.
        if (speakingRef.current) setSpeechError(error instanceof Error ? error.message : 'Local speech output failed.');
      })
      .finally(() => {
        speakingRef.current = false;
        setVyomSpeaking(false);
        setVoiceTranscript('');
        setTimeout(() => {
          if (!speakingRef.current) voiceCapture.current.setMuted(false);
        }, SPEECH_TAIL_MS);
      });
    speechDone.current = done;
    return done;
  }

  /** Stop Vyom mid-sentence and listen again (the orb was pressed, or the user talked over it). */
  function interruptSpeaking(): void {
    speechPlayer.current.stop();
    greetingRun.current += 1;
    speakingRef.current = false;
    setVyomSpeaking(false);
    void window.vyomara.stopSpeaking().catch(() => undefined);
    voiceCapture.current.setMuted(false);
  }

  /** A quiet tone; the microphone ignores it so it is not taken as speech. */
  function cue(kind: 'sent'): void {
    voiceCapture.current.setMuted(true);
    void playEarcon(kind).then(() => {
      if (!speakingRef.current) voiceCapture.current.setMuted(false);
    });
  }

  askByVoice.current = (question, kind) => {
    // Typed requests get answers on screen only.
    if (!voiceListeningRef.current || !currentVoiceRequest.current) return;
    lastVoiceQuestion.current = question;
    voiceSession.current.awaitApproval(kind);
    speak(question);
  };

  async function answerByVoice(approve: boolean): Promise<void> {
    voiceSession.current.clearApproval();
    const file = pendingFileProposals.current[0];
    if (file) {
      setFileOperationProposals(current => current.filter(item => item.id !== file.id));
      try {
        if (approve) await window.vyomara.approveFileOperation(file.id, file.operation === 'delete' ? 'DELETE' : undefined);
        else await window.vyomara.rejectFileOperation(file.id);
      } catch (error) {
        setRequestError(error instanceof Error ? error.message : 'The reviewed file operation failed safely.');
      }
      return;
    }
    const action = pendingActionProposals.current[0];
    if (action) await decideAction(action, approve);
  }

  handleVoiceCommand.current = transcript => {
    const decision = voiceSession.current.decide(transcript, currentRequestPending.current);
    switch (decision.type) {
      case 'greet':
        // "Vyomara?" while Vyom is selected: Vyomara answers.
        void switchTwinQuietly(decision.twin).then(() => speak('Haan, boliye.'));
        break;
      case 'submit':
        cue('sent');
        void switchTwinQuietly(decision.twin).then(() => submitPrompt(decision.text, true));
        break;
      case 'queue':
        cue('sent');
        queuedVoiceCommands.current.push(decision.text);
        break;
      case 'end':
        void speak('Theek hai. Jab zarurat ho, orb dabaiye.').then(() => {
          if (voiceListeningRef.current) void toggleVoiceListening();
        });
        break;
      case 'cancel':
        void cancel();
        speak('Theek hai, rok diya.');
        break;
      case 'answer':
        void answerByVoice(decision.approve);
        break;
      case 'reask':
        speak(`${lastVoiceQuestion.current} Haan ya na boliye.`);
        break;
      default:
        break;
    }
  };

  async function downloadVoiceModel(): Promise<void> {
    if (voiceDownloading || voiceListening) return;
    setVoiceDownloading(true);
    setVoiceDownloadProgress(0);
    setVoiceError(undefined);
    try {
      await window.vyomara.downloadSpeechModel();
      const status = await window.vyomara.getSpeechSetupStatus();
      setSpeechSetup(status);
      setVoiceStarting(true);
      setSpeechSetup(await window.vyomara.setSpeechListening(true));
    } catch (error) {
      setVoiceDownloading(false);
      setVoiceStarting(false);
      setVoiceError(error instanceof Error ? error.message : 'The offline speech model could not be installed.');
    }
  }

  async function toggleVoiceListening(): Promise<void> {
    // While Vyom is talking, the orb means "stop talking, I want to speak".
    if (speakingRef.current) {
      interruptSpeaking();
      // In a conversation the orb only interrupts; otherwise it also starts listening.
      if (voiceListeningRef.current) return;
    }
    if (!speechSetup || voiceStarting) return;
    setVoiceError(undefined);
    setVoiceTranscript('');
    if (!voiceListening && !speechSetup.modelReady) return;
    setVoiceStarting(true);
    try {
      const status = await window.vyomara.setSpeechListening(!voiceListening);
      setSpeechSetup(status);
      if (!status.listeningEnabled) {
        setVoiceStarting(false);
        setVoiceListening(false);
      }
    } catch (error) {
      setVoiceStarting(false);
      setVoiceError(error instanceof Error ? error.message : 'Voice listening could not be changed.');
    }
  }

  function toggleComposerDictation(): void {
    if (dictationRef.current) void stopDictation();
    else void startDictation('main');
  }

  Object.assign(app.actions, { routePhrase, startDictation, stopDictation, speak, interruptSpeaking, cue, answerByVoice, downloadVoiceModel, toggleVoiceListening, toggleComposerDictation });
}
