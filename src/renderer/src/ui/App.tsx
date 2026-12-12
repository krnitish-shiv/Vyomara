import { HistoryPanel } from '../features/history/HistoryPanel.tsx';
import { ActivityPanel } from '../features/activity/ActivityPanel.tsx';
import { SideNav } from '../features/navigation/SideNav.tsx';
import { Composer } from '../features/composer/Composer.tsx';
import { ChatMessageView } from '../features/chat/ChatMessage.tsx';
import { ActionApprovalCard, FileOperationCard } from '../features/approvals/ApprovalCards.tsx';
import { ThinkingMark } from './brand.tsx';
import { YaadKhanaPanel } from '../features/memory/YaadKhanaPanel.tsx';
import { CommandPalette } from '../features/palette/CommandPalette.tsx';
import { Onboarding } from '../features/onboarding/Onboarding.tsx';
import { SaltanatPanel } from '../features/saltanat/SaltanatPanel.tsx';
import { IdentityPanel } from '../features/identity/IdentityPanel.tsx';
import { ModelsPanel } from '../features/panels/ModelsPanel.tsx';
import { PermissionsPanel } from '../features/panels/PermissionsPanel.tsx';
import { Topbar } from '../features/topbar/Topbar.tsx';
import { WelcomeCard } from '../features/welcome/WelcomeCard.tsx';
import { litTwin } from '../features/twin-stage/stage-state.ts';
import { PERSONAS } from '../../../core/persona.ts';
import { useAppStore } from '../app/store.ts';
import { useAppRefs } from '../app/refs.ts';
import type { AppActions, AppCore } from '../app/types.ts';
import { useDesktopEvents } from '../app/desktop-events.ts';
import { usePanels } from '../features/navigation/usePanels.ts';
import { useHistory } from '../features/history/useHistory.ts';
import { useChat } from '../features/chat/useChat.ts';
import { useVoice } from '../features/voice/useVoice.ts';
import { useFarmaanLine } from '../features/ledger/useFarmaanLine.ts';
import { usePersona } from '../features/twin-stage/usePersona.ts';
import { useApprovals } from '../features/approvals/useApprovals.ts';
import { usePipBridge } from '../features/pip/usePipBridge.ts';
import { usePaletteCommands } from '../features/palette/usePaletteCommands.ts';

/**
 * The main window. State lives in one reducer store (`app/store.ts`), refs in
 * `app/refs.ts`; each feature's hook adds its effects and actions. This file
 * derives what the screen shows and places the features.
 */
export function App() {
  const [state, set] = useAppStore();
  const refs = useAppRefs();
  const app: AppCore = { state, set, refs, actions: {} as AppActions };
  usePanels(app);
  useChat(app);
  useDesktopEvents(app);
  useVoice(app);
  useFarmaanLine(app);
  usePersona(app);
  useApprovals(app);
  useHistory(app);
  usePipBridge(app);
  const { paletteCommands, loadPaletteItems } = usePaletteCommands(app);
  const {
    provider, providerError, messages, attachments, planMode, incognito, undoStatus, undoing,
    fileOperationProposals, actionProposals, toolActivities, plan, modelsOpen, permissionsOpen, memoriesOpen,
    identityOpen, saltanatOpen, workModeLabel, pipEnabled, fileOperationConfirmations,
    fileOperationActionPending, actionPendingId, sessionId, historyOpen, sessions, historyLoading,
    historyError, historyNotice, prompt, requestPending, sentPrompt, farmaan, requestError, speechSetup,
    voiceListening, dictation, voiceStarting, voiceDownloading, voiceDownloadProgress, voiceTranscript,
    voiceError, speechError, voiceHearing, vyomSpeaking, persona, personaSaving, personaMenuOpen, liveTurn, showJumpToLatest,
    activityOpen, paletteOpen, onboardingOpen,
  } = state;
  const {
    setProvider, setAttachments, setPlanMode, setIncognito, setModelsOpen, setPermissionsOpen,
    setMemoriesOpen, setIdentityOpen, setSaltanatOpen, setFileOperationConfirmations,
    setPrompt, setRequestError, setShowJumpToLatest, setActivityOpen, setPaletteOpen, setOnboardingOpen, setPersonaMenuOpen,
  } = set;
  const {
    imageInput, dictationRef, messageList, followLatest, promptInput, conversation, historyTrigger,
    activityHeading, historyHeading, fileOperationReview, actionReview, modelsTrigger, modelsHeading,
    permissionsTrigger, memoriesTrigger, memoriesHeading, identityTrigger, saltanatTrigger, saltanatHeading,
    identityHeading, permissionsHeading, personaPicker, personaTrigger,
  } = refs;
  const {
    addAttachments, submitPrompt, submit, cancel, undoLastChange, startNewChat, stopDictation,
    downloadVoiceModel, toggleVoiceListening, toggleComposerDictation, choosePersona, approveFileOperation,
    approveAllFileOperations, rejectFileOperation, decideAction, changePipEnabled, showActivity, closePanel, toggleModels,
    togglePermissions, toggleMemories, toggleIdentity, toggleSaltanat, toggleHistory, openSession,
    continueTask, deleteSessions, pinSession, renameSession,
  } = app.actions;

  const assistantName = PERSONAS[persona].name;
  /** A page other than Activity fills the right-hand panel. */
  const otherPanelOpen = historyOpen || modelsOpen || permissionsOpen || memoriesOpen || identityOpen || saltanatOpen;
  const providerTitle = provider
    ? provider.provider === 'ollama'
      ? `Local Ollama · ${provider.model}`
      : 'Deterministic placeholder'
    : 'Loading provider…';
  // Spec §5.2: the header shows a health dot and the mode; model details are in the tooltip and Saltanat.
  const headerStatus = providerError
    ? 'Engine problem'
    : provider?.provider === 'placeholder'
      ? 'Placeholder · no model'
      : `${provider?.model ?? 'Loading…'} · ${workModeLabel ?? 'Voice + work'}`;
  const taskIsRunning = requestPending;
  const runningActivity = [...toolActivities].reverse().find(item => item.status === 'running');
  const currentTaskState = requestPending
    ? actionProposals.length + fileOperationProposals.length > 0
      ? 'Waiting for your approval'
      : runningActivity?.label ?? 'Thinking…'
    : 'No task running';
  const currentTaskDetail = taskIsRunning
    ? `${toolActivities.length} step${toolActivities.length === 1 ? '' : 's'} so far. Stop cancels the task safely.`
    : 'When a task starts, every step it takes appears here.';
  const pendingApprovals = fileOperationProposals.length + actionProposals.length;
  const voiceOrbAction = speechSetup?.modelReady ? toggleVoiceListening : downloadVoiceModel;
  /** The twin lit in the holograms: called by name in the request, voice turn or draft (door feedback), else the active twin. */
  const litTwinId = litTwin(persona, { ...(sentPrompt ? { sent: sentPrompt } : {}), ...(liveTurn ? { heard: liveTurn } : {}), ...(prompt ? { draft: prompt } : {}) });
  const voiceOrbLabel = vyomSpeaking && voiceListening
    ? `Interrupt ${assistantName}`
    : voiceListening
    ? 'End the conversation'
    : speechSetup?.modelReady
      ? `Talk to ${assistantName}`
      : 'Download offline voice model and start listening';
  // The message box shows what voice is doing: no separate status lines.
  const inConversation = voiceListening && dictation !== 'main';
  const composerMood = dictation === 'main'
    ? 'recording'
    : inConversation
      ? vyomSpeaking ? 'speaking' : 'listening'
      : undefined;
  const composerPlaceholder = dictation === 'main'
    ? voiceHearing ? 'Recording… tap ■ to stop' : 'Recording… speak, then tap ■ to stop'
    : voiceStarting
      ? 'Starting the microphone…'
      : inConversation
        ? liveTurn || (vyomSpeaking
          ? `${assistantName} is speaking… tap the orb to interrupt`
          : requestPending
            ? 'Working on it… say “stop” to cancel'
            : voiceHearing
              ? 'Listening…'
              : 'Listening… speak whenever you’re ready')
        : requestPending ? 'Type the next request; it will wait in line…' : `Message ${assistantName}…`;
  const voiceOrbDisabled = !speechSetup?.runtimeAvailable || voiceStarting || voiceDownloading;
  const voiceOrbTitle = speechSetup?.runtimeAvailable === false
    ? 'Install whisper.cpp to enable offline voice'
    : voiceOrbLabel;
  /** The voice orb, the same in the top bar and on the welcome card. */
  const orb = {
    listening: voiceListening || vyomSpeaking,
    pressed: voiceListening || voiceStarting,
    disabled: voiceOrbDisabled,
    label: voiceOrbLabel,
    title: voiceOrbTitle,
    twin: persona,
    onActivate: () => void voiceOrbAction(),
  };

  return (
    <main className={`app-shell${messages.length > 0 ? ' app-shell-chat-active' : ' app-shell-welcome'}`}>
      <Topbar
        messageCount={messages.length}
        conversationRef={conversation}
        brandActive={requestPending || voiceListening || vyomSpeaking}
        orb={orb}
        statusRef={modelsTrigger}
        statusTitle={`${providerError ?? providerTitle} · click to choose a model`}
        status={headerStatus}
        statusError={Boolean(providerError)}
        modelsOpen={modelsOpen}
        onToggleModels={() => void toggleModels()}
        persona={litTwinId}
        speaking={vyomSpeaking}
        choosing={requestPending || personaSaving}
        onChooseTwin={id => void choosePersona(id)}
      />

      <div className={`workspace${activityOpen ? ' activity-drawer-open' : ''}`}>
        <SideNav
          persona={persona}
          assistantName={assistantName}
          personaSaving={personaSaving}
          personaMenuOpen={personaMenuOpen}
          setPersonaMenuOpen={setPersonaMenuOpen}
          personaPickerRef={personaPicker}
          personaTriggerRef={personaTrigger}
          onChoosePersona={id => void choosePersona(id)}
          requestPending={requestPending}
          onNewChat={startNewChat}
          activityOpen={!otherPanelOpen}
          onToggleActivity={() => {
            // Activity is the panel shown when no other page is open: close the open page.
            // On narrow windows it is a drawer, which this opens (and closes when it is already showing).
            if (otherPanelOpen) {
              showActivity();
              setActivityOpen(true);
            } else {
              setActivityOpen(open => !open);
            }
            requestAnimationFrame(() => activityHeading.current?.focus());
          }}
          pendingApprovals={pendingApprovals}
          onReviewApprovals={() => {
            const review = fileOperationProposals.length > 0
              ? fileOperationReview.current
              : actionReview.current;
            review?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
          conversationCount={sessions.length}
          historyOpen={historyOpen}
          historyTriggerRef={historyTrigger}
          onToggleHistory={() => void toggleHistory()}
          memoriesOpen={memoriesOpen}
          memoriesTriggerRef={memoriesTrigger}
          onToggleMemories={toggleMemories}
          identityOpen={identityOpen}
          identityTriggerRef={identityTrigger}
          onToggleIdentity={toggleIdentity}
          modelsOpen={modelsOpen}
          onToggleModels={() => void toggleModels()}
          permissionsOpen={permissionsOpen}
          permissionsTriggerRef={permissionsTrigger}
          onTogglePermissions={togglePermissions}
          saltanatOpen={saltanatOpen}
          saltanatTriggerRef={saltanatTrigger}
          onToggleSaltanat={toggleSaltanat}
          pipEnabled={pipEnabled}
          onPipEnabled={enabled => void changePipEnabled(enabled)}
        />

        <section className="conversation" aria-label="Conversation" ref={conversation}>
          <div
            className="message-list"
            ref={messageList}
            aria-live="polite"
            onScroll={event => {
              // Follow new text only while the user is at the bottom; scrolling up pauses it.
              const list = event.currentTarget;
              const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
              followLatest.current = atBottom;
              setShowJumpToLatest(!atBottom);
            }}
          >
            <div className="message-list-content">
            {messages.length === 0 ? (
              <WelcomeCard
                assistantName={assistantName}
                orb={orb}
                voiceError={voiceError}
                voiceDownloading={voiceDownloading}
                voiceDownloadProgress={voiceDownloadProgress}
                voiceStarting={voiceStarting}
                voiceListening={voiceListening}
                speaking={vyomSpeaking}
                voiceTranscript={voiceTranscript}
                speechRuntimeAvailable={speechSetup?.runtimeAvailable}
                persona={litTwinId}
                choosing={requestPending || personaSaving}
                onChoose={id => void choosePersona(id)}
              />
            ) : messages.map((message, index) => (
              <ChatMessageView
                key={message.id}
                message={message}
                isLast={message.id === messages.at(-1)?.id}
                requestPending={requestPending}
                onGoAhead={() => void submitPrompt('Go ahead with the plan.')}
                undo={undoStatus.available && undoStatus.requestId === message.id ? { paths: undoStatus.paths, busy: undoing, onUndo: () => void undoLastChange() } : undefined}
                onRate={(rating, note) => {
                  const asked = messages.slice(0, index).reverse().find(item => item.role === 'user')?.content;
                  return window.vyomara.sendFeedback({
                    rating,
                    // Ids of opened conversations restart at 0, so the conversation id keeps them apart.
                    replyId: `${sessionId ?? 'unsaved'}:${message.id}`,
                    twin: persona,
                    reply: message.content,
                    ...(sessionId ? { sessionId } : {}),
                    ...(note ? { note } : {}),
                    ...(asked ? { prompt: asked } : {}),
                  });
                }}
              />
            ))}
            {requestPending && (
              <div className="pending-state" role="status" aria-live="polite">
                <ThinkingMark />
                <span className="thinking-text">{pendingApprovals > 0
                  ? 'Waiting for your approval…'
                  : runningActivity ? `${runningActivity.label}…` : `${assistantName} is thinking…`}</span>
                <button type="button" onClick={() => void cancel()}>Stop</button>
              </div>
            )}
            {fileOperationProposals.map((proposal, index) => (
              <FileOperationCard
                key={proposal.id}
                proposal={proposal}
                confirmation={fileOperationConfirmations[proposal.id] ?? ''}
                busy={fileOperationActionPending === proposal.id}
                anyBusy={fileOperationActionPending !== undefined}
                cardRef={index === 0 ? fileOperationReview : undefined}
                onConfirmationChange={value => setFileOperationConfirmations(current => ({ ...current, [proposal.id]: value }))}
                onApprove={() => void approveFileOperation(proposal)}
                onReject={() => void rejectFileOperation(proposal)}
                onApproveAll={() => void approveAllFileOperations(proposal)}
                onOpenDiff={() => void window.vyomara.openFileDiff(proposal.id).catch(error => {
                  setRequestError(error instanceof Error ? error.message : 'VS Code could not show the diff.');
                })}
              />
            ))}
            {actionProposals.map((proposal, index) => (
              <ActionApprovalCard
                key={proposal.id}
                assistantName={assistantName}
                proposal={proposal}
                busy={actionPendingId !== undefined}
                cardRef={index === 0 ? actionReview : undefined}
                onDecide={(approve, always) => void decideAction(proposal, approve, always)}
              />
            ))}
            </div>
          </div>
          {showJumpToLatest && (
            <button
              className="jump-to-latest"
              type="button"
              onClick={() => {
                followLatest.current = true;
                setShowJumpToLatest(false);
                messageList.current?.scrollTo({ top: messageList.current.scrollHeight, behavior: 'smooth' });
              }}
            >
              ↓ Latest
            </button>
          )}
          <Composer
            mood={composerMood}
            hearing={Boolean(liveTurn) && !prompt}
            onSubmit={event => void submit(event)}
            onAddFiles={files => void addAttachments(files)}
            assistantName={assistantName}
            promptRef={promptInput}
            prompt={prompt}
            setPrompt={setPrompt}
            placeholder={composerPlaceholder}
            requestPending={requestPending}
            waiting={state.farmaanLine.length}
            isDictating={() => Boolean(dictationRef.current)}
            onStopDictation={() => void stopDictation()}
            dictation={dictation}
            onToggleDictation={toggleComposerDictation}
            speechRuntimeAvailable={speechSetup?.runtimeAvailable}
            voiceDownloading={voiceDownloading}
            voiceDownloadProgress={voiceDownloadProgress}
            voiceError={voiceError}
            attachments={attachments}
            setAttachments={setAttachments}
            imageInputRef={imageInput}
            planMode={planMode}
            setPlanMode={setPlanMode}
            incognito={incognito}
            setIncognito={setIncognito}
          />
          <p className={`privacy-note${messages.length === 0 && !requestError && !speechError ? ' visually-hidden' : ''}`} role={requestError || speechError ? 'alert' : 'status'}>
            {requestError
              ? requestError
              : speechError ?? 'Conversations and voice stay on this Mac.'}
          </p>
        </section>

        {saltanatOpen ? (
          <SaltanatPanel
            headingRef={saltanatHeading}
            onClose={() => { setSaltanatOpen(false); saltanatTrigger.current?.focus(); }}
            onOpen={target => {
              if (target === 'models') void toggleModels();
              else setOnboardingOpen(true);
            }}
          />
        ) : identityOpen ? (
          <IdentityPanel
            initialTwin={persona}
            headingRef={identityHeading}
            onClose={() => { setIdentityOpen(false); identityTrigger.current?.focus(); }}
          />
        ) : memoriesOpen ? (
          <YaadKhanaPanel
            initialTwin={persona}
            headingRef={memoriesHeading}
            onClose={() => { setMemoriesOpen(false); memoriesTrigger.current?.focus(); }}
          />
        ) : permissionsOpen ? (
          <PermissionsPanel
            assistantName={assistantName}
            headingRef={permissionsHeading}
            onClose={() => { setPermissionsOpen(false); permissionsTrigger.current?.focus(); }}
          />
        ) : modelsOpen ? (
          <ModelsPanel
            assistantName={assistantName}
            headingRef={modelsHeading}
            disabled={requestPending}
            onSelected={setProvider}
            onClose={() => { setModelsOpen(false); modelsTrigger.current?.focus(); }}
          />
        ) : historyOpen ? (
        <HistoryPanel
          sessions={sessions}
          currentSessionId={sessionId}
          loading={historyLoading}
          error={historyError}
          notice={historyNotice}
          busy={requestPending}
          headingRef={historyHeading}
          onClose={() => closePanel()}
          onOpen={id => void openSession(id)}
          onDelete={deleteSessions}
          onPin={(id, pinned) => void pinSession(id, pinned)}
          onRename={(id, title) => void renameSession(id, title)}
        />
        ) : (
        <>
        <ActivityPanel
          headingRef={activityHeading}
          onClose={() => setActivityOpen(false)}
          running={taskIsRunning}
          assistantName={assistantName}
          {...(farmaan ? { farmaan } : {})}
          {...(provider?.budget ? { budget: provider.budget } : {})}
          plan={plan}
          toolActivities={toolActivities}
          taskState={currentTaskState}
          taskDetail={currentTaskDetail}
          requestPending={requestPending}
          onCancel={() => void cancel()}
          onContinueTask={continueTask}
          voice={{ starting: voiceStarting, listening: voiceListening, setup: speechSetup, transcript: voiceTranscript }}
        />
        </>
        )}
      </div>
      {onboardingOpen && (
        <Onboarding
          onFinish={() => {
            setOnboardingOpen(false);
            void window.vyomara.finishOnboarding().catch(() => undefined);
            requestAnimationFrame(() => promptInput.current?.focus());
          }}
        />
      )}
      {paletteOpen && <CommandPalette commands={paletteCommands} load={loadPaletteItems} onClose={() => setPaletteOpen(false)} />}
    </main>
  );
}
