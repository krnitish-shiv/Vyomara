# renderer features

One folder per screen feature (docs/code-organisation.md §3.3, §5.3). Each holds its component(s), its own CSS, and its hook when it has state or actions (`use*.ts`, taking the `AppCore` of `../app/`). `ui/App.tsx` only derives what the screen shows and places them.

- `topbar/`: `Topbar.tsx`, the top bar (brand, orbital rails, compact orb, engine status).
- `welcome/`: `WelcomeCard.tsx`, the card before the first message.
- `ledger/`: `UnfinishedTasks.tsx`, the "continue unfinished work" card in the Activity panel (padaav 0); `FarmaanCard.tsx` + `bahi-khata.ts`, the top of the Bahi-khata drawer: the current farmaan, budget used (tool calls and minutes against the task budget), desks at work, help requests between desks, verifier and cloud checks. `FarmaanLineCard.tsx` ("Line mein": waiting farmaans with place and cancel) and `useFarmaanLine.ts` (mirrors main's line, queues while busy, starts the head when idle), ADR-0040.
- `history/`: `HistoryPanel.tsx` (saved conversations: groups, search, two-click delete) and `sessions.ts` (pure helpers).
- `activity/`: `ActivityPanel.tsx`, the Bahi-khata drawer (was Tasks & Activity): the farmaan card, plan, tool steps, current task with Stop, traces, voice status.
- `trace/`: `TraceViewer.tsx` + `trace.css`, the trace viewer inside the activity drawer (spec §13): recent requests and the chosen one's span tree with timings; `trace-view.ts` holds the pure helpers.
- `navigation/`: `SideNav.tsx`, the rail (code-organisation §5.2/§5.4): Baat, Bahi-khata (badge for pending approvals), Yaad-khana, Pehchaan, Itihaas, Saltanat, with English tooltips; New conversation at the bottom. Twins are chosen on the twin stage; Models, Permissions and the Mini window live in Saltanat.
- `composer/`: `Composer.tsx` (message box, dictation, send, pictures, Plan first, Incognito: this conversation writes no memory; the state lives in `App.tsx` and resets on a new or opened conversation) and `attachments.ts`.
- `chat/`: `ChatMessage.tsx`, one conversation message (reply, pictures, Go ahead, Undo) and the `ChatMessage` type; `ReplyFeedback.tsx` + `chat.css`, 👍/👎 with an optional note under each reply (saved by `main/ipc/feedback.ts` in `storage/feedback.ts`; every 👎 is an eval candidate, `pnpm eval:candidates`).
- `approvals/`: `ApprovalCards.tsx`, file-change and action approval cards.
- `panels/`: `ModelsPanel` (models, context, voice model, and the **Mode** switch Voice + work ⇄ Deep work of spec §9.2: `#work-mode`, IPC `getWorkMode`/`setWorkMode`), `PermissionsPanel` (grants, full control, the Cloud helper switch of ADR-0035), (become the Saltanat page).
- `twin-stage/`: the twins as point-cloud holograms (`HologramBust.tsx`), on the welcome stage around the orb and small beside the header orb (`TwinsHero.tsx`); `stage-state.ts` (`litTwin`: door feedback, the twin called by name lights before any reply).
- `onboarding/`: `Onboarding.tsx` (first run, voiced by both twins: who they are, that they are AI, privacy, mic test), `steps.ts`, `MicTest.tsx` + `mic-level.ts`.
- `saltanat/`: `SaltanatPanel.tsx` (engines: Ollama health, mode, memory bar, breakers; settings links; Mini window; privacy) and `saltanat.ts` (pure helpers).
- `visual/`: the visual hub: `TableCard.tsx` + `tables.ts` (Markdown tables in replies drawn as tables, inline bars for a numeric column).
- `palette/`: `CommandPalette.tsx` (⌘K: twins, actions, panels, conversations, memories) and `palette.ts` (pure ranking).
- `identity/`: `IdentityPanel.tsx` + CSS, the Pehchaan-patra editor (twin switch, card fields, Save, Reset to default, preview of the rendered card); `SelfSection.tsx`, the evolving self below it (note, Save, changelog with Revert).
- `mood/`: `MoodLine.tsx` + CSS, the mood line (words · cause) under the twin picker.
- `memory/`: `YaadKhanaPanel.tsx` + `memory.css`, Yaad-khana: one tab per twin (what that twin can read, by the SQL access rule), groups Niji / About the twin / About you / About the other twin / the world / projects, a provenance line per item (heard by, when, how, kept from), Pin, Edit, Forget, Export all, two-click Forget today. A Yaadein | Diary | Hunar switch shows the twin's nightly diary (`DiaryView.tsx`: read, Hide/Show, Forget) and the skills the owner taught (`TaughtSkillsView.tsx`: steps, Delete; ADR-0040). `yaad-khana.ts` holds the pure grouping, diary and provenance helpers. See `memory/README.md`.
- `pip/`: `PipView.tsx`, the Mini window.
- `voice/`: `voice-capture`, `voice-dictation`, `speech-player` (microphone, dictation, playback).
- `activity/activity.ts`: labels and icons for tool activity.

Hooks: `navigation/usePanels.ts` (which panel is open, toggles, focus, Escape, ⌘K), `history/useHistory.ts`, `chat/useChat.ts` (send, stream, pictures, undo, Stop, new conversation), `voice/useVoice.ts` (listening, turns, dictation, speaking, voice commands), `twin-stage/usePersona.ts`, `approvals/useApprovals.ts`, `pip/usePipBridge.ts`, `palette/usePaletteCommands.ts`. The store and refs are in `../app/`.

`ui/` keeps the shell: `App.tsx`, `brand.tsx`, `markdown.tsx`, `earcon.ts`, assets. Styles live in `../styles/` (ordered files imported by `index.css`).
