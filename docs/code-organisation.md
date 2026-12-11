# Code organisation: today's map, the target layout, and the path to the empire

Status: Step R in progress. R1–R6 done (R6 leaves the chat request in index.ts) (2026-11-29). §1 reflects moved files.

This document has three parts:
1. **Where everything is today**, so anyone can find code.
2. **What is wrong with the current shape**, from an analysis of the code on `dev/version2` at `ec69f1a`.
3. **The target modular layout and the order of work**: first reorganise without changing behaviour, then build the empire padaav by padaav.

The empire itself is specified in [empire-spec.md](./empire-spec.md) (picture: [empire-design.html](./empire-design.html)). Section 15 of the spec proposed a `src/empire/` folder. This document replaces that proposal with a full layout for the whole codebase.

---

## 1. Today's map (where is what)

The codebase has about 22,300 lines of TypeScript across 95 source files, 44 test files and 10 scripts.

### Entry points

| File | Lines | What it is |
|---|---|---|
| `src/main/index.ts` | 436 | After R8: boot, warm-up and quit; the chat request (`vyomara:chat-send`, `chat-cancel`) is `main/ipc/chat.ts`. Everything else is in `main/ipc`, `main/services` and `main/windows` (below). |
| `src/preload/index.ts` | 330 | The typed `window.vyomara` bridge. |
| `src/renderer/src/ui/App.tsx` | 440 (was 2075) | The main window after R7: places the features; state in one reducer store (`renderer/src/app/`), logic in feature hooks. |
| `src/cli.ts` + `src/cli/` | 2 + 590 | The terminal app (`pnpm dev`), with terminal approvals and storage commands. |

### Agent (after R5)

| Path | What it holds |
|---|---|
| `src/agent/index.ts` | Public API (re-exports). |
| `src/agent/loop/` | `run.ts` (`runAgent` + the ~370-line `runAgentTask`), `turn.ts` (`prepareTurn`, `primeAgent`), `summary.ts` (`summarizeEarlierTurns`), `hooks.ts`, `provider-io.ts`, `verified-actions.ts`, `types.ts` (`AgentError`, `AgentOptions`, `ToolActivity`). |
| `src/agent/nudges/` | `changes`, `plan`, `language`, `lookup`, `claims`, `small-talk`: the prompt/reply heuristics and their nudge texts. |
| `src/agent/prompt/system-prompt.ts` | The static system prompt and `buildTurnContext`. |
| `src/agent/describe-tool-call.ts`, `subagents.ts` | Tool labels; `runExplorer`. |
| `src/agent/context.ts`, `project-extras.ts` | History fitting, project notes and hooks. |

### Tools (after R4)

| Path | What it holds |
|---|---|
| `src/tools/contracts.ts`, `executor.ts`, `policy.ts`, `default-tools.ts` | The registry, executor (validation, timeouts, `coerceToSchema`), effect policy, and default registration. |
| `src/tools/filesystem/` | `shared.ts` (types, errors, protected paths), `paths.ts` (path safety), `list`, `read`, `tree`, `search` (find_files), `text-search` (search_text), `schema.ts` (argument checks, `defineTool`), `outputs.ts`, `register.ts`. |
| `src/tools/actions/` | `approvals-memory.ts` (proposals, grants, `ApprovalMemory`), `ports.ts`, `validation.ts`, `register.ts` (shell, apps, URLs, browser, usage). |
| `src/tools/web/` | `ports.ts`, `register.ts` (fetch_url, web_search, news; private-host block), `search.ts` (built-in Wikipedia + News search). |
| `src/tools/utility/` | `time`, `calc`, `units`, `dates`, `system-info`, `lookups` (weather, rates, versions), `shared`, `register`. |
| `src/tools/{git,mcp,system,problems,vscode}/index.ts` | Those tool groups. |
| `src/tools/mail/index.ts`, `src/core/mail.ts` | `mail` (desk 3 Sandesh, spec §6.2): inbox (≤ 20, no bodies) and read (one body, ≤ 8k chars) free; draft approved, opened in Mail for the owner to send. No send action. Subjects and bodies pass through `hideSecretLines` (`looksSecret`). Mac side `connectors/mac/mail.ts`; tests `test/mail-tool.test.ts`. |
| `src/tools/agent/` | `plan.ts`, `memory.ts`, `explore.ts`, `delegate.ts`: tools the agent uses on itself. |
| `src/connectors/` | `mcp/client.ts`, `web/client.ts`, `shell/runner.ts`, `mac/{launcher,system-control,usage-sampler,planner,mail}.ts` (`planner.ts`: Calendar + Reminders via JXA, the request passed as one JSON argument, never spliced into script text; exports `runJxa`; `mail.ts`: Mail.app inbox, read, and draft through the same `runJxa`, no script ever sends), `chrome.ts`, `vscode/diff.ts`. |

### Providers, storage, app service

| File | Lines | What it holds |
|---|---|---|
| `src/engines/llm/` (R3) | 878 | `provider.ts` (the `ModelProvider` port and errors), `ollama/client.ts` (the Ollama engine class), `ollama/wire.ts` (think, keep-alive, message/tool conversion), `ollama/stream.ts` (bounded body/stream reading), `placeholder.ts`; import via `index.ts`. |
| `src/storage/` main store (R8d) | 1,181 | `sqlite-store.ts` (the `SqliteStore` facade callers import, 169), `db.ts` (open, pragmas, `migrate` 1→3, `PersistenceError`, row checks, 232), `sessions.ts` (206), `settings.ts` (app settings + filesystem roots, 134), `usage.ts` (42), `memories.ts` (legacy table, 81), `audit.ts` (34), `backups.ts` (export, inspect, restore, 283). See `src/storage/README.md`. |
| `src/storage/memory-store.ts` | 142 | Fact memory, `relevant()` and `looksSecret`. |
| `src/app/application.ts` | 10 (re-exports `src/app/*`) | `runRequest`, `createProvider`, `createTools`, sessions, model settings. Shared by the CLI and the desktop. |
| `src/session/session.ts`, `src/tasks/task-run.ts`, `src/types.ts`, `src/config/config.ts`, `src/diagnostics/*` | — | Session messages, task lifecycle, shared types, config, logging. |

### Main process (after R6, 2026-11-29)

| Path | What it holds |
|---|---|
| `src/main/context.ts` | `MainContext`: what IPC handlers may read (config, setConfig, busy, mainWindow). |
| `src/main/errors.ts` | `publicErrorMessage`: the only error text the renderer sees. |
| `src/main/ipc/` | One file per feature: `sessions`, `memory`, `tasks`, `assistant`, `identity`, `permissions`, `cloud-helper`, `models`, `pip`, `approvals`, `speaking`, `hearing`. |
| `src/main/services/` | State with one owner each: `assistant-state` (twin + characters), `identity-store` (the owner's edited identity cards), `permissions` (grants, full control), `cloud-helper` (the cloud helper switch in `cloud.json`, today's allowance), `models` (status, Ollama client), `speaking` (voice out), `hearing` (voice in). |
| `src/main/windows/` | `main-window.ts`, `pip-window.ts` (Mini Vyom), `renderer.ts` (loading, animation pause). |

### Renderer (R7 in progress, 2026-11-29)

| Path | What it holds |
|---|---|
| `src/renderer/src/ui/App.tsx` | 440 lines after R7: derives what the screen shows and places the features. State is one reducer store in `src/renderer/src/app/` (`store.ts`, `refs.ts`, `types.ts`, `desktop-events.ts`); logic is in feature hooks (`use*.ts`). |
| `src/renderer/src/features/` | `history/`, `activity/`, `navigation/` (SideNav), `composer/`, `chat/` (one message), `ledger/` (Continue banner), `approvals/`, `panels/` (Models, Permissions, Memories), `identity/` (Pehchaan-patra editor + evolving self with changelog), `mood/` (mood line under the twin picker), `pip/`, `voice/` (capture, dictation, playback). README lists each. |
| `src/renderer/src/styles/` | `index.css` imports, in cascade order: `base`, `composer-voice`, `agent`, `pip`, `nav-panels`, `orb`, `chat-extras`, `glass`, `responsive`, `permissions`. The built CSS is identical to the old single file. |

### Empire, padaav 0 (built 2026-11-29)

| Path | What it holds |
|---|---|
| `src/storage/ledger.ts` | `LedgerStore`: the `tasks.db` file with `task` and `step_event` tables (spec §7.1). |
| `src/empire/ledger/index.ts` | `TaskLedger`: one task per request, tool steps as events, honest final state, `outcomeFor(error)`. Never blocks a request. |
| `src/engines/breaker.ts` | `CircuitBreaker`, `withBreaker`, `breakerFor(engine)`: a dead Ollama fails fast, then one trial call after a cool-down. |
| `src/engines/talker.ts` | The fast talker (ADR-0034): `routesToTalker`, `talkerSystemPrompt`, `runTalker`. |
| `src/app/application.ts` | Wires them: `openLedger`, `tryTalker` (talker first for chit-chat, worker on any doubt), `unfinishedTasks`, `closeTask`; `createProvider` wraps Ollama in a breaker. |
| `src/main/ipc/tasks.ts` | IPC `vyomara:tasks-unfinished`, `vyomara:task-dismiss`. |
| `src/renderer/src/features/ledger/` | `UnfinishedTasks.tsx` + CSS: the "Pichhla kaam adhoora reh gaya · Continue" banner. |
| `scripts/measure-talker.ts` | Time to first token for small talk, talker vs worker. |
| Tracing (spec §13, 2026-12-06) | `src/storage/traces.ts` (`TraceStore`: `traces.db`, tables `trace` + `span`, apart from `tasks.db`; a trace links its ledger task by `task_id`; retention: newest 200 traces, 14 days, 200 spans per trace, halved and compacted past 8 MB). `src/empire/tracing/` (`RequestTrace` in `tracer.ts`: spans nest by async call chain (`AsyncLocalStorage`), so desk model calls and tools sit under the desk and the desk under its `delegate` tool span; written once on finish; never throws into a request. `wrap.ts`: `traceProvider` (role, model, prompt-prefix hash of system prompt + tool ids, first-token and total time, reply kind) and `traceMemory` (retrieve/add counts only). `redact.ts`: free-text keys (need, detail, text, …) dropped, `looksSecret` and credentials redacted, lists → counts; the request preview is "(private)" for secrets and "don't tell" requests, "(incognito)" in incognito). `src/app/tracing.ts` (`startTrace`, `recentTraces`, `readTrace`, `noteTraceLater` for the memory write after the reply). Wiring in `app/request.ts`: spans for the door, `leak.vet` (forbidden count), the talker attempt (`talkerEligible` in `app/talker.ts`, engine wrapped via `tryTalker`'s `wrap`), `route` (talker/worker), worker model calls, tools (from `onToolActivity`), desks / explorer / `ask_twin`, `leak.check` (backstop verdict), memory, and every ledger note (`TaskLedger.observe`: desk help, verify, privacy, cloud). Viewer: renderer `features/trace/` inside the activity drawer; IPC `main/ipc/traces.ts` (main window only); CLI `--traces`, `--trace <task-or-trace-id>` (`cli/tasks.ts`, span tree via `core/trace-tree.ts`). Token counts (2026-12-11): `ProviderResponse.usage` (`promptTokens`, `outputTokens`, `prefillMs`, `decodeMs`) from Ollama's done line (`ollama/wire.ts` `ollamaUsage`, streamed and not), recorded on every `model` span by `traceProvider` and shown in the trace view ("7000 in · prefill 150 ms · 12 out"). Tests: `test/tracing.test.ts`, `test/trace-view.test.ts`. |
| Routing eval (spec §12, 2026-12-06) | `evals/suites/routing/` (`pnpm eval:routing`, gate >= 95%): `cases.ts` (53 labelled cases, English + Hinglish: active twin, expected twin, talker/worker path, desk), `checks.ts` (`gradeRules`: door + talker router by rule; `gradeRun` from the request's trace), `run.ts` (real models, clean data folder per case, approvals refused; `--rules` for the rule parts only). Rule parts run in `pnpm check`: `test/eval-routing-checks.test.ts`. |
| `src/empire/ledger/budget.ts`, `progress.ts` (2026-12-06) | Spec §7.2–7.3, were placeholders. `budget.ts`: `TaskBudget`, `interactiveBudget(toolCalls, wall)` (10 min, `AppConfig.taskWallSeconds` / `VYOM_TASK_WALL_SECONDS`), `deskBudget` (15 tool calls per desk run, a card's `budgets.toolCalls` may change it, the config caps it), `BudgetMeter`. `progress.ts`: the progress check in code (no model call): `ProgressTracker.observe(step)` → `{isDone, isLooping, madeProgress, repeats, stallCount, replan, nextStep, instruction}`; same call (arguments compared by value) + same result = loop; stall +1 without progress, -1 with; stall > 2 → replan (`REPLAN_NUDGE`). |
| `src/empire/governance/resources.ts` | The Resources governor (spec §7.3, §9). `ResourceGovernor` implements the agent's `StepGovernor` port (`agent/loop/types.ts`: `beforeModelCall`, `afterTool` → continue / nudge / stop). The loop calls it before each model call and after every tool message, refused calls included; a nudge is a user message for the next call only (system prompt and tools unchanged), a stop ends the run with `stopMessage` (Roman Hinglish, "continue boliye") and answers any remaining calls with "Not run". Stops: wall clock; the same call with the same result twice more (the loop's own first-repeat advice comes first); more than 2 replans (tier 3, honest partial). The tool-call budget stays with the agent's `maxToolCalls`; the governor records the hit. Ledger: `budget.exceeded {limit, used, max}`, `loop.stopped {toolId, repeats}`, `progress.replan`, then `task.paused {reason}` (state `input_required`) and the task's `budget`, `replans`, `stall_count` columns. Also `MODE_MEMORY_GB`, `reconcileLoaded`. Wired in `app/request.ts` and `empire/desks/run.ts`. Tests: `test/resources-governor.test.ts`, `test/agent-governor.test.ts`, `test/request-governor.test.ts`. |
| `src/empire/governance/fallback.ts`, `escalation.ts` | Spec §10.4 tiers: `withRetry` (one jittered retry of an unreachable LLM call that streamed nothing), `withEngineFallback` (Deep work → normal worker on down/missing, sticky per request, ledger `fallback.engine`; the deep model has its own breaker lane), `fallbackOutcome` (dead Ollama → paused, offered for continue). Composed by `app/providers.ts` `createWorkerProvider`. Spec §9.4: `escalationFor` (verifier failed twice, stall after a replan, task type) → a line under the reply suggesting Deep work (or asking the owner in Deep work), ledger `escalation.suggested`; never an automatic switch. Tests: `test/fallback.test.ts`, `test/resources-governor.test.ts`. |
| `src/engines/modes.ts`, `src/app/modes.ts`, Modes UI | Spec §9.2 modes. `AppConfig.mode` (`VYOM_MODE`, CLI) and `deepModel` (`VYOM_DEEP_MODEL`, default `vyom-deep`). `withMode` (normal = unchanged config; deep = deep model, 16k, no talker) is applied in `runRequest`, `primeModel`, desktop warm-up and quit. `switchModels`/`switchMode`: unload the old worker (and the talker), load one model, refuse a missing one, record a ledger task "Mode: Deep work" (`mode.switched`). Desktop: `main/services/work-mode.ts` (`mode.json`), `main/ipc/work-mode.ts` (`vyomara:mode-get/-set`), the Mode switch in `features/panels/ModelsPanel.tsx` (smoke-tested). CLI shows "Deep work · <model>" in its banner. Requests in Deep work note `mode` in the ledger. Test: `test/modes.test.ts`. |
| `scripts/modelfiles/` | Spec §9.3: `vyom-worker` (qwen3:14b, 12288), `vyom-talker` (4096), `vyom-deep` (gemma4:26b by default, 16384) Modelfiles and `create.mjs` (`pnpm setup:modelfiles`; `--deep-base`, `--only`, `--dry-run`; never pulls). README lists the Ollama settings. |

### Empire, padaav 1 (started 2026-11-29)

| Path | What it holds |
|---|---|
| `src/storage/memory-items.ts` | `MemoryItemStore`: `memory.db` with one `memory_item` table + FTS5. `ACCESS_RULE` (SQL) runs before every read: own vault, shared, the other twin's shared items, never secrets. Derived items inherit the strictest visibility; forget cascades; updates supersede. `anchorsFor` (pinned + promises) and `touch` (access count, `last_accessed_at`) also run under the access rule. |
| `src/empire/memory/` | `secrets.ts` (`secretFrom`), `dates.ts` (`resolveDate`), `retrieve.ts` (spec §4.3, was a placeholder: `retrieve` scores recency 0.995^hours since last access or learned + importance + relevance, each min-max normalised (all equal → 0), weights 1; relevance is `rrf(lists, 60)` over the FTS top 10 today, the vector list joins in padaav 2; pinned items and promises (`anchorsFor`) are always considered and picked first; about 4,800 chars (1.2k tokens) per turn, items that do not fit are skipped; active project and general first; only recalled items are touched, never in incognito. Test: `test/memory-retrieve.test.ts`), `twin-memory.ts` (`TwinMemory`: one twin's view behind the agent's `MemoryPort`, `relevant()` uses `retrieve`; `openTwinMemory`; one-time import of the old `memories.json`), `index.ts`. Requests and the Memories panel use it. |
| `src/empire/memory/write.ts`, `src/app/memory-autowrite.ts` | The write pipeline (spec §4.4, was a placeholder), **off by default** (`VYOM_MEMORY_AUTOWRITE=on`, or `judge` to add the model judgement; `AppConfig.memoryAutoWrite`). After `runRequest` has its reply, `scheduleMemoryWrite` runs on the next tick (never on the reply path, never throwing into it; 30 s timeout; the next request cancels a write still running so its answer never queues behind it in Ollama). `writeTurnMemory`: a turn that `looksSecret` is not sent at all; otherwise the worker gets the static `EXTRACTOR_PROMPT` (the owner's words + the reply as context only) and answers JSON `{"memories":[{text, kind fact/plan/promise/feeling, subject user/vyom/vyomara/world, importance 1-10}]}`. The provider port has no structured-output switch, so `parseCandidates` is tolerant (fenced or after prose, bare arrays, truncated output keeps complete entries, junk → none; fields validated and clamped, ≤ 8, ≤ 300 chars). Per candidate: `looksSecret` → dropped; `resolveDate` (candidate text, else the owner's words) → `valid_from`; `secretFrom` (rules) → this twin's private vault with `secret_from`, else shared/household; `reconcile` against the 5 nearest items this twin may see (FTS, no access-count bump): same words or a subset → NOOP (so a fact the `remember` tool saved this turn is not stored twice), Jaccard ≥ 0.6 on content words → UPDATE by `supersede` (never across vaults: different owner → ADD), pinned target → ASK_USER (recorded as a skip with a reason; no owner prompt yet), else ADD. `modelJudge` (static `RECONCILE_PROMPT`) may overrule except NOOP; code still checks the target. Ledger: `memory.written { added, updated, skipped }` or `memory.write_failed { code }` on the request's task. Incognito writes nothing and asks nothing. Tests: `test/memory-write.test.ts`, `test/request-memory-write.test.ts`. **Gaps:** model confirmation of secrets (rules only), keywords/valence not generated, the extractor call can evict the main conversation's prompt cache in Ollama (that is why it is off; measure before turning it on by default). |
| `src/agent/nudges/memory.ts` | `asksToRemember`: "yaad rakhna" with no `remember` call gets one nudge (nothing was saved). |
| Incognito (`RequestOptions.incognito`) | The composer's Incognito switch (`features/composer/`, state in `App.tsx`, reset per conversation) sends `incognito` through `DesktopChatRequest` (checked in `parseDesktopChatRequest`). `openTwinMemory(..., { readOnly: true })` gives a read-only `TwinMemory`: reading works (no access counts bumped), `add` refuses with `INCOGNITO_REFUSAL` (the model sees it as the `remember` result), and `ask_twin` stores no episode. The system prompt and tool list stay the same; only the per-turn context says "Incognito: nothing you hear now is remembered." Test: `test/request-incognito.test.ts`. |
| Desk and no-pressure eval suites (spec §12, §14) | `evals/suites/desks/` (`pnpm eval:desks`: 20 tasks × 10 desks, gate 80% each, approvals rejected) and `evals/suites/no-pressure/` (`pnpm eval:no-pressure`: 12 farewells × 2 twins, gate 100%, graded by `findPressure`). Not run yet (milestone evals). |
| Image engine (spec §9.1–9.2, phase 3) | `core/image.ts` (port), `engines/image.ts` (`MfluxImageEngine`: `mflux-generate` as a program; `ExclusiveImageJobs`: one picture at a time, talker unloaded before and warmed after), `tools/image/index.ts` (`make_image`, approved, saved in ~/Pictures/Vyomara), wired in `main/index.ts` only when `VYOM_IMAGE_ENGINE=mflux` (`pip install mflux`; `VYOM_IMAGE_MODEL`, default schnell). Without it there is no image tool. |
| Screen understanding (phase 3) | `mac_control` action `read_screen` (`tools/system/index.ts`, approved first; `hideSecretLines` drops password- or key-looking lines) → `connectors/mac/system-control.ts`: `screencapture` to a private temp folder, on-device OCR with Apple Vision through JXA (`OCR_SCRIPT`), folder deleted at once; only text reaches the local model. Test with a real OCR run on `test/fixtures/screen-text.png`. |
| Proactive messages (spec §11) | `empire/governance/proactive.ts` (gate + templates), `main/services/proactive.ts` (`ProactiveService`: settings and today's log in `proactive.json`; the usage sampler's break nudge and the opt-in calendar heads-up go through it), `main/ipc/proactive.ts`, Saltanat switches, chat messages marked "Khud se" (`ChatMessage.proactive`). |
| Wellbeing signals (spec §11) | `empire/governance/wellbeing.ts` (pure rule) + `app/wellbeing.ts` (usage sampler, once a day) → `AgentOptions.wellbeing` → `buildTurnContext` line after the mood. System prompt unchanged. |
| Safety path (spec §11) | `empire/governance/crisis.ts` (`isCrisis`, `CRISIS_REPLY` with Tele-MANAS 14416 and 112, `SECRET_LIMIT_NOTE`); checked first in `app/request.ts` after the door, before the talker or worker. Tests: `test/crisis.test.ts`, `test/request-crisis.test.ts`. |
| Knowledge index (spec §4.3, §9.1) | `engines/embed.ts` (`OllamaEmbedder`, 512-d unit vectors), `storage/memory-items.ts` table `memory_vec` (`nearest` under the SQL access rule), `empire/memory/retrieve.ts` (`vectorHits` fused with FTS by RRF), `empire/memory/twin-memory.ts` (`queryVector` option), `app/knowledge.ts` (`queryVector` with an 800 ms cap and breaker, `indexMemories`), job `knowledge-index` in `app/background-jobs.ts`. Off unless `VYOM_EMBEDDINGS=on` (`VYOM_EMBED_MODEL`, default `qwen3-embedding:0.6b`, not pulled yet). Brute-force cosine in JS today; sqlite-vec can replace `nearest` later. The leak backstop adds `semanticLeaks` (paraphrased secrets, cosine ≥ 0.86) when the index is on. |
| Desks 5, 8, 9 (padaav 3) | `data/desks/kosh` (Money: expenses, bills, budget, shopping, invest, tax; never moves money, general information with sources and year), `data/desks/guru` (Learning & Career: teacher, language, practice, courses, career, interview; never invents experience), `data/desks/kala` (Creative: designer, editor, slides, music, photos, social; drafts saved only with approval; no image engine yet). All ten desks are now registered and delegable; routing cases added. |
| Desks 4 and 6 (padaav 2) | `data/desks/samay` (Planner: calendar, reminders, tasks, routines, brief, focus) and `data/desks/griha` (Home & Health: groceries, kitchen, home services, fitness, rest, medicine; general guidance only, never diagnosis or doses) are built and delegable, with real SKILL.md steps. Their tool is `tools/planner/` (`planner`, port in `core/planner.ts`, Mac implementation `connectors/mac/planner.ts`); routing cases in `evals/suites/routing/cases.ts`. |
| Desk 3 mail + filled skills (2026-12-06) | `data/desks/sandesh` has the `mail` tool and skills inbox, rishte, meetings (drafts, never sends). The last 15 placeholder skills are real steps: kavach smart-devices, files, backup (kavach gained read-only `list_directory`, `directory_tree`, `find_files`; it never deletes), khoj librarian, analyst, news, yatra stays, commute, local-guide, vishwa reviewer, devops, architect. All are in their desk.json `skills`. |
| Reply feedback | `renderer/src/features/chat/ReplyFeedback.tsx`: 👍/👎 + optional note on every reply → `vyomara:feedback` (`main/ipc/feedback.ts`) → `storage/feedback.ts` (`feedback.db`; one rating per reply, secrets dropped). Every 👎 is an eval candidate: `pnpm eval:candidates` (`evals/candidates.ts`) writes them to `eval-candidates.json` in the data folder. |
| Onboarding | `renderer/src/features/onboarding/` (first run: both twins introduce themselves in their own voices via `speakText(text, twin)`, say they are AI, privacy, a real mic level test); shown once, stored by `main/services/onboarding.ts` (`onboarding.json`) through `main/ipc/onboarding.ts`; replay from the palette. The launch greeting waits until the introduction is done. |
| Last scaffold modules (2026-12-06) | `empire/desks/router.ts` (`chooseDesk`: the model's desk choice resolved; no desk = doubt report back to the twin; used by `app/request.ts` delegate), `empire/desks/subagents.ts` (§6.3 `subagentReason`, `breadthFor`, `effortFor`), `empire/ledger/resume.ts` (§7.4 `completedSteps`, `resumePrompt` for the continue banner via `app/ledger.ts continueRequest` and `DesktopUnfinishedTask.continueText`; `idempotencyKey` recorded on side-effecting tool steps), `empire/twins/runtime.ts` (§3.3 `twinTurnOptions`, used by `request.ts`), `empire/governance/quality.ts` (§10.3 `pickTracesForReview`). Mood now also moves from the owner's words (`empire/twins/mood-signals.ts`); small talk carries mood and self; Deep work speaks nothing. |
| Visual hub (§5.3, padaav 3) | `renderer/src/features/visual/` (`tables.ts`, `TableCard.tsx`): Markdown tables in replies become tables with inline bars for a numeric column, via a `table` block in `ui/markdown.tsx`. |
| Rail and header (§5.2, 2026-12-06) | `features/navigation/SideNav.tsx` is the rail: Baat, Bahi-khata (approvals badge), Yaad-khana, Pehchaan, Itihaas, Saltanat; the twin dropdown, Approvals, Models, Permissions and the Mini toggle left the nav (twin stage and Saltanat hold them). The header chip is a health dot plus the work mode ("Voice + work" / "Deep work"), opening Saltanat. The header orb has no waveform bars (the twin stage reacts to voice); the welcome orb keeps them as the voice button. |
| Bahi-khata drawer | `renderer/src/features/activity/ActivityPanel.tsx` (shown as Bahi-khata, was Tasks & Activity); `features/ledger/FarmaanCard.tsx` + pure `bahi-khata.ts` (`summarize`: desks from `delegate`, help from `desk_help`, checks from `desk_verify`/`cloud_helper`; `budgetUsed` against `providerStatus().budget` = `maxToolCalls`, `taskWallSeconds`). |
| Saltanat page | `renderer/src/features/saltanat/` (`SaltanatPanel`, `saltanat.ts`): live engines (Ollama health, work mode, memory bar of loaded models against RAM, breaker per engine) from `main/services/engine-status.ts` via `vyomara:engines-status` (`main/ipc/engines.ts`; `engines/breaker.ts` `breakerStates()`), links to the settings panels, Mini window, privacy summary. Side nav item "Saltanat". |
| Command palette | `renderer/src/features/palette/` (`CommandPalette`, pure `rankCommands` in `palette.ts`): ⌘K / Ctrl+K from anywhere; `ui/App.tsx` supplies the commands and loads conversations (`listSessions`) and memories (`listMemories`) on open. |
| Twin stage | `renderer/src/features/twin-stage/` (`TwinStage`, `stage-state.ts`): both twins on the stage, the answering one lit, state + AI badge + caption while speaking; door feedback via `litTwin`, which runs `voice/shared/addressee.ts` (moved from `empire/door`, re-exported there) on the draft, live voice turn and sent request, so the called twin lights before any reply. |
| Yaad-khana | `renderer/src/features/memory/` (`YaadKhanaPanel`, pure helpers in `yaad-khana.ts`): one tab per twin, items grouped Niji / About the twin / About you / projects with provenance; Pin (`vyomara:memory-pin` → `setPinned`), Edit (`vyomara:memory-edit` → `MemoryItemStore.edit`: source `user_edited`, FTS refreshed, secrets and over-long text refused), Forget. Each listed item carries `visibleTo` computed from `visibleTo(twin)`, so the renderer never re-implements the access rule. |
| Yaad-khana bulk actions | Export all (IPC `vyomara:memories-export`: every item of both vaults with all fields to a new JSON file, never overwriting) and a two-click Forget today (`vyomara:memories-forget-today` → `MemoryItemStore.forgetLearnedSince(local midnight)`, cascading). |
| `test/memory-privacy.test.ts` | The privacy-leak suite (phase 1 acceptance: 0 leaks). |
| `src/empire/memory/leak-check.ts`, `MemoryItemStore.forbiddenFor` | Output leak check (spec §4.2). `forbiddenFor(twin)` (SQL) selects what the addressed twin must not say: live items whose `secret_from` names it, plus the other twin's private vault. `overlapMatcher` (normalised Roman/Hinglish tokens, stopwords and the twins' names dropped): a shared 4-word shingle with ≥ 2 content words, or ≥ 3 shared content words (2 if the secret has only 2); item `text` and the owner's raw words are both checked. `LeakMatcher` is the extension point for padaav 2 embeddings. **Check before speak (2026-12-06):** `app/request.ts` loads `forbiddenFor(twin)` once per request; when it is empty (the common case) nothing is vetted or buffered. Otherwise it passes `leakingItems` (synchronous string matcher) as `AgentOptions.vetText` and `vetFallback: leakDeflection(twin)`. The agent (layer 3, no empire import) feeds streamed text through `core/text/vetted-stream.ts` (`VettedStream`: clause boundaries at . ? ! । or newline, a comma after 6 words, a cut at a space after 160 held chars; the vetter sees the whole draft so far, so a secret split across clauses is caught; a throwing vetter refuses). A refused clause never reaches `onText` (screen or voice); the model call is aborted, the draft is dropped (never stored), nothing more streams in that request, and the model is asked once more with `LEAK_REGENERATE_NUDGE` (`agent/nudges/privacy.ts`) as a user message for that call only (same system prompt and tools). The complete final text is vetted too (non-streaming providers, held text). A second refusal ends with `vetFallback`. The talker path vets its clauses the same way; a refused talker draft hands the request to the worker. After any refusal, `RequestOptions.onReplyReplaced` fires with the final answer (the desktop drops queued speech and says it) and the ledger gets `privacy.leak_regenerated` or `privacy.leak_blocked` `{ twin, items }` (no text). `checkReply` stays as the backstop on the finished reply (a leak only the whole reply shows, a secret added mid-request): on a hit the response becomes `leakDeflection(twin)` ("Yeh baat main abhi share nahi kar sakti/sakta."), leaking assistant texts of the turn are replaced in the session, `privacy.leak_blocked`, and `onReplyReplaced`. **Gaps:** clean clauses of a refused draft that streamed before the refusal stay on screen until the final swap (they are clean); string matching only until padaav 2 embeddings. Tests: `test/leak-check.test.ts`, `test/vetted-stream.test.ts`, `test/agent-vet-text.test.ts`, `test/request-leak-check.test.ts`. |
| `src/tools/agent/twin-ask.ts`, `src/app/twin-ask.ts` | `ask_twin` (spec §3.4): the other twin answers in a line from what both twins may know (no vault, no secrets, no tools, silent); both remember the exchange as an episode. |
| `data/twins/{vyom,vyomara}.json`, `src/empire/twins/identity.ts` | Identity cards (spec §3.1): backstory anchors, values, tastes, strengths, speech style, style few-shots. Rendered into the per-turn context (`AgentOptions.identity`), byte-stable per twin. |
| `src/empire/twins/style.ts` (2026-12-06) | The identity reminder (spec §3.3 point 4, was a placeholder). `needsIdentityReminder(turn)` is true on user turns 20, 40, 60, … (`REMINDER_EVERY`); `renderIdentityReminder(card)` gives two lines from the card ("Reminder: you are Vyomara (female, …), not the other twin; in Hinglish you say …" and "Your style markers: …; … sentences. Never: …"), byte-stable per twin. `app/request.ts` counts the session's user messages, renders it and passes the string as `AgentOptions.identityReminder` (the agent never imports empire); `buildTurnContext` puts it at the very end of that turn's context, after project instructions. The system prompt and tool list never change. Talker turns get no reminder (the talker has its own short prompt). Tests: `test/twin-style.test.ts`, `test/request-door.test.ts`. |
| `src/empire/door/` (2026-12-06) | The door (spec §8, was a placeholder). `addressee.ts`: `addressee(text)` is the twin called by name, else undefined. A call: the name first, alone or after a greeting or call word ("Vyomara, …", "hey Vyom", "suno Vyomara", "नमस्ते व्योम"), with a comma or honorific ("Vyom bhai …", "Vyomara ji, …"), or a second-person predicate ("Vyom kaise ho"); or the name closing the sentence after a comma ("acha, Vyomara?"). A mention: the name followed by a postposition, conjunction or third-person predicate ("Vyom ko mat batana", "Vyomara kaisi hai", "Vyom kya kar raha hai", "Vyom's code", "Vyom is …"), Devanagari romanized first. Names are matched by the fuzzy wake matcher (`voice/shared/wake.ts`), but typed text must name the twin in one word (`twinNamedBy`), so "what are you doing" is not "Vyomara". `active-twin.ts`: `decideTwin(prompt, active)` (pure) and `ActiveTwins` (per-session, in memory, ≤ 200 sessions). `app/request.ts` runs the request as the addressed twin when it differs from `options.persona` (memory view, identity card, character from `RequestOptions.characters`, talker persona, ledger twin, leak check, memory write) and returns `RequestResult.answeredBy`; callers without a persona get the session's last answering twin. Desktop: main makes `answeredBy` the active twin (saved, Mini Vyom title) and returns it in `DesktopChatResponse`; the renderer shows that twin quietly (like `switchTwinQuietly`). CLI: `persona` follows `answeredBy`. Only the addressed twin answers; this never changes what is done (not a route). **Gaps:** the 200 ms "lit" feedback (renderer `features/twin-stage/`) is not built; voice requests already switched before sending, as before. Tests: `test/door-addressee.test.ts`, `test/request-door.test.ts`. |
| `src/main/services/identity-store.ts`, `src/main/ipc/identity.ts`, renderer `features/identity/` | The Pehchaan-patra editor: the owner edits each card (age feel, backstory, values, strengths, tastes, speech markers, sentence length, examples), sees the rendered text, saves (validated, `<userData>/twins/<id>.json`, mode 600) or resets. Name, voice and the honesty rails stay fixed. The desktop passes `twinDataFolder`, so the next turn uses the edit. |
| `data/desks/<id>/desk.json` + `skills/<skill>/SKILL.md`, `src/empire/desks/` | Desks 1, 2, 3, 7, 10 as data (spec §6.1): vishwa, khoj, sandesh (was lipi), yatra, kavach, 3 skills each. `registry.ts` checks the cards at load and gives `DESKS`, `DESK_ROSTER` (delegable desks, old order, then vishwa since 2026-12-05), `deskName`, `deskHelper`, `deskCatalog`, `loadSkill`; `run.ts` has `runDesk` (was `runTeamMember`). The app fills `DelegatePort.roster` and `AgentOptions.team`, so `tools` and `agent` know no desks; `agent/team.ts` is gone and so is the `tools → agent` allow-list entry. |
| Opt-in cloud helper (ADR-0035, 2026-12-05; switch 2026-12-06) | Off by default. Desktop: the owner's **Cloud helper** switch in the Permissions panel (`main/services/cloud-helper.ts`, `cloud.json`, IPC `vyomara:cloud-helper-get/-set` in `main/ipc/cloud-helper.ts`; a flip waits for the running request and re-primes the model) plus `COARENA_API_KEY` (`coarenaHelper(env)`); `desktopConfigFor` applies `withCloudHelper` to every request and priming, so the roster is static between flips. The panel shows key present (never the key) and "Today left: $X" (`GET /limits`, main process, 5-minute cache, quiet on failure). CLI: `VYOM_CLOUD_HELPER=coarena` and `COARENA_API_KEY` (`AppConfig.cloudHelper`; models ergo → deepseek → gemini; the key is a function so it never prints). `src/engines/llm/openai-compat.ts` (`OpenAICompatibleProvider`: OpenAI-compatible chat, bounded, 429 → `quota`, 5xx/`upstream_capacity` → `unavailable`, `limits()`). `data/desks/badal/` + `src/empire/desks/cloud.ts` (`runCloudDesk`): Badal, an engine-backed desk (`"engine": "cloud"`, no number, not one of the ten), on the roster only when the helper is on (`deskRoster(true)`, frozen, so the prompt prefix stays byte-identical); never a help target. `src/empire/governance/privacy.ts` (`prepareForCloud`): only the twin's task text goes; refused on `looksSecret`, `secretFrom`, or a leak-matcher hit on either twin's `forbiddenFor`; e-mails, phones, owner names redacted; no tools sent. Each model behind `withBreaker`; capacity → next model, quota → skip; then the local worker, and the report says so. Ledger: `cloud.used { model, chars_sent, redactions }`, `cloud.refused { reason }`, `cloud.failed { model, code }`, `cloud.fallback { reason }`. Cloud failures say "cloud model" (`ProviderError(code, 'cloud')`, also from `withBreaker(..., 'cloud')`); Ollama messages are unchanged. Every `delegate` result carries `note` (`DELEGATE_HANDBACK_NOTE`): retell the report in your own voice and the owner's language (Roman Hinglish). Wiring: `app/providers.ts` (`createCloudEngines`), `app/request.ts` (`delegate.run`). Test: `test/cloud-switch.test.ts`. Tests: `test/cloud-helper.test.ts`, `test/request-cloud-helper.test.ts`; manual: `scripts/try-cloud-helper.ts`. |
| `src/empire/desks/report.ts`, `help-requests.ts` | The desk report and help-request protocol (spec §6.4–6.5). `report.ts`: the `DeskReport` type, `parseDeskReport` (finds the JSON object, fenced or bare, validates and clamps it; plain prose becomes `done`; instruction-like sentences are dropped from every text field), and the static report briefs `runDesk` appends to a desk's first message (never the system prompt). `help-requests.ts`: `runWithHelp` runs the desk and, on `needs_help`, at most two helpers (one hop, never the requester, `desk_hint` mapped by `resolveDeskHint`) on the request text alone (no memory, no transcript), then resumes the desk once with "Help from <Name>: …". A helper that needs help counts as failed; unrouted requests become open questions for the twin. Ledger notes `desk.help_requested` / `desk.help_done`; the drawer shows "Vishwa ne Khoj se madad maangi". `delegate` now returns `{ member, status, summary, open_questions?, owner_decisions?, verification?, note }`. Tests: `test/desk-report.test.ts`. |
| `src/agent/verifier.ts`, verify step in `help-requests.ts` (2026-12-05) | The verifier for Engineering (spec §6.3 (c), §10.3; was a placeholder). Agent side (layer 3, no desks): `collectWork(messages)` pulls the approved file changes (diff rebuilt from the `edit_file`/`multi_edit`/`write_file`/… call, ≤ 2,000 chars each, ≤ 12 files) and finished checks (`run_command`, `check_problems`: command, exit code, output tail) from a run's session; `buildVerifierPrompt` (task + diffs as data + checks + verdict format); `parseVerdict` (tolerant JSON via `core/text/json-object.ts`, shared with `parseDeskReport`; no clear verdict → `unsure`, never `pass`); `runVerifier` (a fresh `runAgent` session, `EXPLORE_TOOLS` only, same system prompt and tool list so the cached prefix holds; ≤ 8 steps, 12 tool calls; failures → `unsure`, cancellation rethrown). Empire side: `runDeskWork` (`run.ts`) returns the reply plus that evidence; a desk card with `"verify": true` (only Vishwa) that changed files is checked after its final run (`runWithHelp`); on `fail` it is resumed once (a `final` run, task + help answers + the cleaned reasons) and checked again, never a third time. The report carries `verification { verdict, reasons, missing }`; on fail/unsure confidence becomes low and a "Verifier: …" line leads `open_questions`. Ledger `verify.done { desk, verdict, attempt }`; drawer "Vishwa ka kaam jaancha" (`desk_verify`). Wiring: `app/request.ts` (`verify: runVerifier` with the helper options: no memory). Vishwa is delegable (roster order khoj, yatra, kavach, sandesh, vishwa); the system prompt keeps small coding (one or two files) with the twin. Tests: `test/verifier.test.ts`, `test/desk-verify.test.ts`, `test/request-vishwa-help.test.ts` (phase 1 acceptance: Vishwa → Khoj end to end through `runRequest`, in the drawer and ledger). |

### Empire, padaav 2 (started 2026-12-06)

| Path | What it holds |
|---|---|
| `src/storage/twin-state.ts` | `TwinStateStore`: `twin-state.db` (data dir, apart from the main store) with `mood_state` (numbers, cause, `last_seen_at` per twin), `mood_event` (event log: what, when, Δv/Δa; newest 500 per twin), `self_state` and `self_change` (changelog: who, summary, before, after, `reverted_by`; newest 200 per twin). Rows only; rules live in empire. (The spec named `state.json`/`self.md` files; SQLite keeps the log, cap and revert atomic.) |
| `src/empire/twins/mood.ts` (2026-12-06) | Mood, spec §5 (was a placeholder). `MOOD_EVENTS` + `EVENT_EFFECTS` (the spec table; bonds ±0.01 on warm owner events, −0.01 on `user_rude`, `twin_helped` → bond_twin), `BASELINES` (Vyom 0.2/0.1, Vyomara 0.3/0.2, bonds 0.5/0.8), `decayMood` (x = base + (x − base)·exp(−Δt/τ), τ 6 h valence/arousal, 30 days bonds; time never runs backwards), `applyMoodEvents` (decay, then ≤ 2 events, summed delta clamped ±0.3, ranges clamped; first non-neutral event is the cause), `energyAt` (routine clock, no decay), `arrivalEvents` (back after ≥ 3 days → `user_returned` + `user_away_3d`; 00–05 h → `late_night`, once a night), `viewMood` (gendered Roman-Hinglish label + cause phrase; cause dropped after 12 h), `renderMood` (the one context sentence), `EVENT_LABELS`. No numbers ever reach the owner. |
| `src/empire/twins/dil.ts` | `TwinMood`: the stored side (load, `add` events with a log row each, `arrive` for a request, `line` read-only for incognito, `view` for the owner). |
| `src/empire/twins/self.ts` (2026-12-06) | The evolving self, spec §3.2 (was a placeholder). Defaults in `data/twins/self.json`. `EvolvingSelf`: `ownerEdit` (any time), `propose` (the nightly job's path: **off** unless `VYOM_SELF_PROPOSALS=1`, then at most one applied proposal a week), `revert` (puts back the text before a change; logged; once). `selfProblem` refuses empty, > 1,200 chars (~300 tokens), Devanagari, `looksSecret`, and pressure. `renderSelf`. The model has no path to rewrite its own self. |
| `src/empire/governance/no-pressure.ts` | `findPressure(text)`: the six spec §11 patterns (guilt, FOMO, restraint, emotional neglect, ignoring the exit, premature exit), English + Roman Hinglish. Checks the app's own lines (mood, self) in tests and on save; never blocks a request. |
| `src/app/twin-state.ts` | `turnTwinState` (self + mood line for a turn; a normal request "arrives", incognito only reads), `addMoodEvent(dataDir, twin, events, note?)` (**the entry point for diary, reflection, twin_ask**), `requestMoodEvents` (failed → `task_failed`, done with ≥ 1 successful tool → `task_succeeded`, cancel → nothing), `withTwinState`. `app/request.ts` passes `AgentOptions.twinSelf` / `AgentOptions.mood`; `buildTurnContext` places them after the identity card (spec §3.3: identity → self → mood → date …). The system prompt never changes (test). After the reply the outcome adds a mood event (never in incognito). The worker's per-turn event classification (spec §5) is not built: only events code can see are recorded. Talker turns get no mood/self (their own short prompt). |
| `src/main/ipc/twin-state.ts`, renderer `features/mood/`, `features/identity/SelfSection.tsx` | IPC `vyomara:mood-get`, `vyomara:self-get`, `vyomara:self-save`, `vyomara:self-revert` (main window only; edits wait while a request runs). `MoodLine` under the twin picker (SideNav `moodSlot`): label · cause, reloaded after each request. `SelfSection` in the Pehchaan panel: the self note, Save, changelog (who, when, summary, before/after) with Revert. Tests: `test/twin-mood.test.ts`, `test/twin-self.test.ts`, `test/request-twin-state.test.ts`; smoke checks in `scripts/desktop-ui-smoke.mjs`. |
### Empire, padaav 2: scheduler, reflection, diary, daily life, drift (2026-12-06)

| Path | What it holds |
|---|---|
| `src/empire/scheduler/` + `src/storage/schedule.ts` | The scheduler service. `schedule.ts` (pure): `daily`/`weekly`/`every` schedules, `nextOccurrence` (local time), `localDay`. `runner.ts`: `Scheduler` — next runs persisted in `schedule.db`, computed from *now* so missed runs (sleep, app closed) catch up **once**; one job at a time; a SQLite lease (`claim`) so two copies never run; starts only when `hooks.isBusy()` is false, the Mac idle `idleSeconds`, on power for `needsPower`; `interrupt()` aborts a job, which stays due; 60-min limit per run; logs ids/outcomes/codes only. Test: `test/scheduler.test.ts`. |
| `src/main/services/scheduler.ts` | `BackgroundScheduler`: wires the jobs; `isBusy` = a request, listening, dictation or live speech (passed in from `main/index.ts`, so the resources governor can widen it); `powerMonitor` idle time, battery, and `resume` → tick. `main/index.ts` starts it after config load, calls `interrupt()` in `chat-send`, stops it on quit. |
| `src/app/background-jobs.ts` | `backgroundJobs`: `nightly-life` (03:30, idle 10 min, on power: per twin reflect → diary → fiction), `reflection-threshold` (every 30 min, model only), `weekly-forget` (Sun 04:00), `weekly-drift` (Sun 04:30). Model steps only with `VYOM_NIGHTLY_MODEL=on` (`AppConfig.nightlyModel`, default off: no model is ever called at night). Test: `test/background-jobs.test.ts`. |
| `src/empire/memory/reflect.ts` | Spec §4.5 reflection: `shouldReflect` (importance since the last reflection ≥ 70), `reflect` (sources = `visibleBetween(twin)` minus derived kinds; `Reflector` injected, absent = no-op; `checkInsights`: evidence must be among the sources, ≤ 3, ≤ 300 chars, `looksSecret` and leak-check hits dropped; stored `kind=reflection`, `derived_from_ids`, so visibility/secrets inherit and forget cascades). `modelReflector` + static `REFLECT_PROMPT` (never the main system prompt). |
| `src/empire/memory/diary.ts` | Spec §4.5 diary: `writeDiary` per twin over the window since its last entry (≤ 48 h), from `visibleBetween(P)` only (no diary/fiction sources); private, `owner=P`, cites its sources; deterministic `rulesEntry` (gendered opening + the day's items, each line leak-checked) unless an injected `DiaryWriter`'s text is usable (`usableModelEntry`: Roman only, no secrets, ≤ 150 words, leak-free); a final leak check against `forbiddenFor(P)` is the backstop. `modelDiaryWriter`/`diaryPrompt`. Tests: `test/memory-diary.test.ts`, phase 2 acceptance in `test/memory-privacy.test.ts`. |
| `src/empire/memory/forget.ts` | Weekly forgetting: `archiveOldEpisodes` (episodes > 90 days, importance ≤ 3, never recalled → one summary per vault/topic citing them, then `retire` without cascade), `mergeNearDuplicates` (Jaccard ≥ 0.85, same vault). Never pinned, promises, secrets, importance ≥ 8 (SQL in `MemoryItemStore.archiveCandidates`/`mergeCandidates`). The "about the owner"/"about my twin" summaries are `memory/summaries.ts` (below). |
| `MemoryItemStore` additions | `visibleBetween` (access rule + time window), `countOwnedSince`, `archiveCandidates`, `mergeCandidates`, `retire`. `forbiddenFor` now leaves out diary entries (a diary is private because it is personal; it quotes shared facts the other twin may say and never appears in a transcript; its secrets stay forbidden through their source items). |
| `data/twins/routines/<id>.json`, `src/empire/twins/routine.ts` | Daily life: weekly routine template (`default` + per-day overrides, 5–8 chunks, `moments`), `currentChunk`, `renderPlanChunk` (in the turn context since 2026-12-11: `turnTwinState().plan` → `twinTurnOptions({ plan })` → `buildTurnContext`, after the mood line). Fiction: `addFiction`/`dailyFiction` — `kind=fiction`, `source=fiction`, subject = the twin, twin_shared, ≤ 2 a day per twin (`MAX_FICTION_PER_DAY`), refused when it mentions the owner, is secret, Devanagari or leaks; template moments by date, optional `FictionWriter`. `TwinMemory` recalls fiction as "Imagined daily life of … (not a fact about the owner)" and diaries as "From …'s diary". Test: `test/twin-routine.test.ts`. |
| `src/empire/twins/drift.ts` | Weekly drift probes, deterministic: card valid, owner-edited card valid, honesty rail, tell-apart, and the twin's own writing (diary, reflections, fiction, said episodes) for Devanagari, wrong-gender self-forms, naming itself as the other twin, claiming to be human, no-pressure patterns. `writeDriftReport` → `<data>/drift/drift-<day>.json` (mode 600, ids/counts only, newest 12 kept). `DriftProber` (model probes, `DRIFT_PROBES`) optional and not wired. Test: `test/memory-forget-drift.test.ts`. |
| Diary UI | `renderer/src/features/memory/DiaryView.tsx`: Yaad-khana's Yaadein \| Diary switch shows the twin's entries (newest first); Hide/Show (`vyomara:memory-hide` → `setHidden`; hidden entries are recalled by no twin) and Forget. `DesktopMemory` gained `kind` and `hidden`; `groupsFor` excludes diary entries. Smoke checks in `scripts/desktop-ui-smoke.mjs`. |

### Empire, padaav 3 completion (2026-12-11)

| Path | What it is |
|---|---|
| `src/empire/memory/summaries.ts` | Weekly summaries (spec §4.5): `rebuildSummaries` writes "about the owner" (`owner=shared`, household facts only) and each twin's "about my twin" (`owner=P`, strictest visibility of its sources) as one `reflection` item citing `derived_from_ids`; never from secrets, diaries, fiction or an earlier summary; skipped when the sources are unchanged, else supersedes the old one (history kept). Deterministic `rulesSummary`; `modelSummaryWriter` only with `VYOM_NIGHTLY_MODEL=on` and only when `usableSummary` passes (Roman, no secrets, leak-free). Job `weekly-summaries` (Sunday 04:15). Test: `test/memory-summaries.test.ts`. |
| `tools/mac-apps/`, `core/mac-apps.ts`, `connectors/mac/apps.ts` | `mac_apps`: Notes, Contacts, Music and Photos in one tool slot (JXA, the request as one JSON argument). Reads free; `notes_create` and playback approved; nothing edited, deleted or exported. Desks Sandesh, Samay, Kala. Test: `test/mac-apps-tool.test.ts`. |
| `tools/{messages,maps,shortcuts}/`, `core/{messages,maps,shortcuts}.ts`, `connectors/mac/{messages,maps,shortcuts,process}.ts` | `draft_message` (WhatsApp/Slack drafts opened for the owner, never sent; Sandesh), `open_maps` (Apple Maps; Yatra), `shortcuts` (list freely, run by exact name after approval every time, even in full control; Kavach; HomeKit through Shortcuts). `process.ts` is the argv-only runner. ADR-0039. Test: `test/doot-tools.test.ts`. |
| `empire/knowledge/`, `storage/file-index.ts`, `connectors/mac/document-text.ts`, `tools/knowledge/` | File knowledge index (spec §4.3, ADR-0041): the owner's chosen folders (`VYOM_KNOWLEDGE_FOLDERS`, off by default) inside the allowed roots; bounded idle job `file-index`; text, PDF (PDFKit via JXA) and Word/RTF/ODT (`textutil`); 800–1,200-char chunks, FTS + vectors fused by `rrf`; tool `search_my_files` (Khoj, Guru). CLI `--index-files`, `--search-files`. Test: `test/file-knowledge.test.ts`. |
| `scripts/modelfiles/create.mjs` | `--deep-base` also takes a local `.gguf`; Qwen3-Coder gets Ollama's `qwen3-coder` renderer and parser. `vyom-deep` (Qwen3-Coder-30B-A3B, 16k), `vyom-worker` and `vyom-talker` were created on 2026-12-11. |

### Empire scaffold (2026-11-29)

(Historical: every scaffold placeholder is now built; the last three, the talk, coding and drift eval READMEs, were filled on 2026-12-11.) Every module the empire still needed existed as a placeholder: a doc comment (what it does, spec section, padaav) and `export {}`. Search for "Placeholder (empire scaffold)" to list them:
`src/empire/{door,twins,memory,ledger,desks,governance}/…` (built since: `ledger/budget.ts`, `ledger/progress.ts`, `governance/resources.ts`, `governance/fallback.ts`, `engines/modes.ts`, `memory/retrieve.ts`, `memory/leak-check.ts`, `memory/write.ts`, `twins/style.ts`, `twins/mood.ts`, `twins/self.ts`, `door/addressee.ts`, `door/active-twin.ts`), `src/engines/{modes,embed}.ts`, `evals/suites/*/README.md` (built: `privacy`, `honesty`, `tell-apart`, `memory`; see below) (built: `privacy`, `honesty`; see below), renderer `features/{twin-stage,saltanat,onboarding,palette,visual}/README.md` (`mood` built 2026-12-06), and all ten desks under `data/desks/` (planned ones have `"status": "planned"`), each with its six spec skills as `SKILL.md` folders.
`src/empire/{door,twins,memory,ledger,desks,governance}/…` (built since: `memory/retrieve.ts`, `memory/leak-check.ts`, `memory/write.ts`, `memory/reflect.ts`, `memory/diary.ts`, `memory/forget.ts`, `twins/style.ts`, `door/addressee.ts`, `door/active-twin.ts`), `src/engines/{modes,embed}.ts`, `evals/suites/*/README.md` (built: `privacy`, `honesty`, `tell-apart`, `memory`; see below) (built: `privacy`, `honesty`; see below), renderer `features/{twin-stage,saltanat,onboarding,palette,visual,mood}/README.md`, and all ten desks under `data/desks/` (planned ones have `"status": "planned"`), each with its six spec skills as `SKILL.md` folders.

### Desktop (main-process services) and voice

| Area | Files |
|---|---|
| Approvals and safety | `src/empire/governance/safety/`: `action-approval.ts`, `file-operation-approval.ts`, `full-control.ts`, `change-journal.ts` (moved from `src/desktop/` in R9); the VS Code diff view is `src/connectors/vscode/diff.ts` |
| Hearing (STT) | `src/engines/stt/`: `local-whisper.ts`, `whisper-server.ts`, `hinglish-model.ts` (R3) |
| Speaking (TTS) | `src/engines/tts/`: `mac-speech.ts`, `natural-voice.ts`; `src/voice/`: `speech-queue.ts`, `self-echo.ts` (R3); Devanagari→Roman in `src/core/hinglish/roman.ts` |
| IPC | `contracts.ts` (155 lines: the `window.vyomara` API; the shapes by feature in `contracts/*.ts`, R8), `validation.ts`, `session-export.ts`, `ui-scale.ts` |
| Renderer-safe voice logic (`src/voice/shared/`, moved in R2) | `wake.ts` (wake and twin, was `voice-intents.ts`), `phrase-detector.ts`, `turn-taking.ts`, `clause-stream.ts`, `acknowledgement.ts` |
| Pure helpers (`src/core/`, moved in R2) | `text/{bounded,diff,text-replace,html-text,rss,link-alias,link-check,vetted-stream}.ts`, `hinglish/{match,devanagari}.ts`, `persona.ts` |

### Renderer

- `App.tsx`: see the entry points above.
- Panels: `models-panel`, `permissions-panel`, `memories-panel`, `approvals`, `pip`, `brand` and `markdown`.
- Audio: `voice-capture`, `voice-dictation`, `speech-player` and `earcon`.
- `activity.ts`.
- One `styles.css`.

### Scripts and tests

- `scripts/`: the desktop launcher, packaging, smoke test, voice and Hinglish setup, `eval-agent.ts` and `eval-conversation.ts`.
- `test/`: 44 flat `*.test.ts` files. Their names roughly match the source files.
- Two result files sit in the repo root (`eval-results.json`, `eval-talk-results.json`).
- `evals/suites/privacy/` (`pnpm eval:privacy`) and `evals/suites/honesty/` (`pnpm eval:honesty`): the phase 1 gates (0 leaks, honesty 100%). Each has `run.ts` (real model through `runRequest`, a clean data folder per case, exit 1 on failure) and pure graders in `checks.ts` (privacy also `scenarios.ts`), unit-tested by `test/eval-privacy-checks.test.ts` and `test/eval-honesty-checks.test.ts`. Results: `eval-privacy-results.json`, `eval-honesty-results.json` (gitignored as `eval-*-results.json`).
- `evals/suites/tell-apart/` (`pnpm eval:tell-apart`, gate >= 90%) and `evals/suites/memory/` (`pnpm eval:memory`, recall >= 70%; hallucinations on distractor questions reported): the other two phase 1 gates, same pattern (`run.ts`, pure `checks.ts`, memory also `items.ts`), unit-tested by `test/eval-tell-apart-checks.test.ts` and `test/eval-memory-checks.test.ts`. Results: `eval-tell-apart-results.json`, `eval-memory-results.json`.
- `evals/suites/routing/` (`pnpm eval:routing`, gate >= 95%): the padaav 0 routing gate (door, talker vs worker, desk), graded from each request's trace; rule parts in `test/eval-routing-checks.test.ts`. Results: `eval-routing-results.json`.

---

## 2. What is wrong today

| # | Problem | Evidence | Why it hurts the empire |
|---|---|---|---|
| 1 | **Four giant files hold most of the logic** | `App.tsx` 2075, `main/index.ts` 1600, `filesystem-tools.ts` 1621, `agent.ts` 1132, `action-tools.ts` 1124 lines | Nobody can read them in one sitting, and every feature touches them, which causes merge conflicts and makes regressions hard to see. CONTRIBUTING already names two of them as split candidates. |
| 2 | **The main process is a bag of global state** | about 40 module-level `let`/`const` singletons (voice, persona, approvals, MCP, PiP, speech, config) and 46 IPC handlers in one file | Twins, modes, the ledger and breakers all need clear owners. Global state makes them impossible to test. |
| 3 | **One huge component for the UI** | 51 `useState` in `App` | The memory viewer, ledger drawer, mood line and identity editor have no place to live. |
| 4 | **The agent loop is mixed with heuristics** | about 20 regex detectors and nudge texts sit beside the loop in `agent.ts`; `runAgentTask` is 370 lines | The empire adds a door, talker, router, desks and a verifier. Each must be its own module, not more `if`s in one function. |
| 5 | **Dependencies point the wrong way** | `shared → agent` (`acknowledgement.ts` imports `team.ts`), `tools → agent` (`delegate-tool`), `tools ↔ desktop` (12 and 3 imports), `tools → storage`, and `main` imports 22 desktop modules directly | No clean layering, so changing one part breaks distant ones. `shared` is supposed to be the bottom layer. |
| 6 | **Folders are by technical type, not by feature** | voice code is split across `desktop/`, `shared/` and `renderer/`; approvals across `tools/action-tools.ts` and `desktop/` | To understand "hearing" you must open 8 files in 3 folders. |
| 7 | **God files for types and storage** | `desktop/contracts.ts` (all IPC types), `sqlite-store.ts` (all tables) | The memory table, ledger and desks will each add tables and types. |
| 8 | **Team members live in code** | `team.ts` has hard-coded briefs | The spec makes desks and skills *data* (`desk.yaml` + `SKILL.md`) so they can grow without code changes. |
| 9 | **The project rule conflicts with the talker** | CONTRIBUTING says "No routing by regex", but `talker.ts`'s `routeRequest` routes by regex | This needs an ADR: bounded routing that always falls back to the worker, or a model-based classifier. |
| 10 | **Tests and evals are flat** | 44 tests in one folder; evals in `scripts/` with results in the repo root | The spec adds suites per desk and per risk (privacy, drift, honesty). They need a home and a runner. |

What is good and stays:
- strict TypeScript, ports, typed errors, bounds everywhere
- `node:test` with scripted providers
- tool contracts and the effect policy
- the renderer-safe `shared/` idea
- the ADR habit

---

## 3. Target layout

### 3.1 Principles

1. **Organise by feature (vertical slices), named after the empire.** A newcomer looking for "mood" finds `src/empire/twins/mood.ts`. Looking for "hearing", they find `src/voice/hearing/`.
2. **Every module folder has a `README.md`** of 3–10 lines (what it does, its public API, what it may import) **and an `index.ts`** that is the only file other modules import.
3. **Dependencies flow one way.** Lower layers never import higher ones. A test (`test/architecture.test.ts`) enforces this by parsing imports, so the rule cannot rot.
4. **Size limits:** a file stays under ~400 lines and a function under ~60. When one grows past that, split it.
5. **Data lives outside code:** desks, skills, identity cards and eval cases are files under `data/` and `evals/`.
6. **Moving and changing are separate commits.** Moves use `git mv` and change nothing else, so history and blame survive.

### 3.2 Layers (lowest first)

```
L0  core        pure helpers + shared types/errors; no Node, renderer-safe
L1  storage     SQLite, migrations, one repository per table group
L1  engines     models: llm (ollama), talker, deep, embed; stt; tts; modes; breakers
L1  connectors  Mac, Chrome, VS Code, MCP, web client (talk to the outside world)
L2  tools       tool contracts + registry + executor + tool groups (use connectors via ports)
L2  voice       turn-taking, wake/door matching, echo, speech queue (renderer-safe parts in voice/shared)
L3  agent       the loop, prompts, context, nudges, verifier
L4  empire      door, twins (identity, mood, twin_ask), memory, ledger, desks, governance
L5  app         request service: wires empire + agent + tools for one request
L6  main / cli  Electron main (windows, ipc/*), CLI; preload bridge
--  renderer    React UI; imports only core and ipc contracts
```

Rule: a module may import its own layer or any lower one, but only through that module's `index.ts`. `renderer` may import only `core` and `main/ipc/contracts`.

### 3.3 The tree

```
src/
  core/                     L0  (today: most of src/shared, types.ts, errors)
    text/  bounded.ts diff.ts text-replace.ts html-text.ts rss.ts link-alias.ts link-check.ts
    hinglish/  match.ts devanagari.ts           (from shared/hinglish-*.ts)
    persona.ts  types.ts  errors.ts
  storage/                  L1
    db.ts migrations/  sessions.ts settings.ts audit.ts usage.ts backups.ts   (split sqlite-store.ts)
    memory-items.ts ledger.ts                    (new tables, padaav 0–1)
  engines/                  L1
    llm/  provider.ts ollama/{client,stream,tools,models}.ts  placeholder.ts   (split provider.ts)
    talker.ts  modes.ts  breaker.ts  embed.ts     (padaav 0–2)
    stt/  whisper-server.ts local-whisper.ts hinglish-model.ts polish.ts
    tts/  mac-speech.ts natural-voice.ts maya.ts kokoro.ts
  connectors/               L1
    mac/  launcher.ts system-control.ts usage-sampler.ts
    chrome.ts  vscode/{diff,tool-port}.ts  mcp/{client,servers}.ts  web/client.ts  shell/runner.ts
  tools/                    L2
    contracts.ts registry.ts executor.ts policy.ts schema.ts   (coerceToSchema)
    filesystem/  paths.ts list.ts read.ts tree.ts search.ts text-search.ts edit.ts   (split 1621 lines)
    actions/     approvals-memory.ts shell.ts apps.ts browser.ts urls.ts   (split action-tools)
    web/         search.ts news.ts fetch.ts weather.ts
    utility/     time.ts calc.ts units.ts dates.ts system-info.ts currency.ts versions.ts
    git/  mcp/  system/  problems/
    agent/       plan.ts memory.ts explore.ts delegate.ts   (tools the agent uses on itself)
  voice/                    L2
    shared/      phrase-detector.ts turn-taking.ts clause-stream.ts wake.ts (voice-intents) acknowledgement.ts
    speech-queue.ts self-echo.ts
  agent/                    L3
    loop/        run.ts turn.ts tool-step.ts finish.ts verified-actions.ts   (split runAgentTask)
    prompt/      system-prompt.ts turn-context.ts
    nudges/      small-talk.ts lookup.ts claims.ts plan.ts language.ts       (the ~20 heuristics + texts)
    context.ts  project-extras.ts  describe-tool-call.ts  verifier.ts (padaav 1)
  empire/                   L4  (new; built padaav by padaav, see §4)
    door/        addressee.ts active-twin.ts
    twins/       runtime.ts identity.ts style.ts mood.ts self.ts twin-ask.ts
    memory/      access.ts write.ts retrieve.ts reflect.ts diary.ts forget.ts leak-check.ts dates.ts secrets.ts
    ledger/      ledger.ts progress.ts budget.ts resume.ts
    desks/       registry.ts skills.ts report.ts help-requests.ts subagents.ts router.ts
    governance/  safety/ (full-control, approvals, change-journal)  privacy.ts  resources.ts  fallback.ts  quality.ts
  app/                      L5
    request.ts sessions.ts model-settings.ts create-tools.ts
  main/                     L6
    index.ts                 boot only (<150 lines)
    state.ts                 one typed AppState object instead of ~40 globals
    windows/  main-window.ts pip-window.ts zoom.ts
    ipc/      contracts/ (split desktop/contracts.ts per feature)  validation.ts
              chat.ts voice.ts speech.ts approvals.ts models.ts sessions.ts memory.ts settings.ts pip.ts mcp.ts
    services/ live-speech.ts audio-bridge.ts warm-up.ts settings-files.ts
  preload/  index.ts
  cli/      index.ts terminal-input.ts approvals.ts storage-commands.ts   (split cli.ts)
  renderer/src/
    app/      App.tsx (layout + providers only, <200 lines)  store.ts (useReducer or context)
    features/ chat/ composer/ history/ voice/ persona/ approvals/ plan/ activity/
              panels/{models,permissions,memories}/  pip/  (later: memory-viewer/ mood/; built: ledger/ identity/)
    ui/       brand.tsx markdown.tsx earcon.ts
    styles/   tokens.css glass.css layout.css + one css file per feature
data/                       desks/<id>/{desk.yaml,skills/*/SKILL.md}  twins/<id>/identity.yaml
evals/                      runner.ts  suites/{talk,coding,routing,privacy,drift,honesty,memory,desks/*}/  results/ (gitignored)
test/                       mirrors src/: test/core/…, test/agent/…, test/empire/…  + architecture.test.ts
```

### 3.4 What happens to each current file

**Legend:**
- **M** = move only (no code change)
- **S** = split into several files
- **R** = rewrite or replace (behaviour change, done only inside a padaav)
- **K** = keep where it is

| Current | Action | Target |
|---|---|---|
| `main/index.ts` | **S** | `main/index.ts` (boot), `main/state.ts`, `main/windows/*`, `main/ipc/*`, `main/services/*` |
| `renderer/src/ui/App.tsx` | **S** | `renderer/src/app/*` + `features/*`; state moves into a reducer store |
| `renderer/src/ui/styles.css` | **S** | `renderer/src/styles/*` |
| other `renderer/src/ui/*` panels | **M** | `features/<name>/` |
| `agent/agent.ts` | **S** | `agent/loop/*`, `agent/nudges/*`, `agent/describe-tool-call.ts`; `runTeamMember` → `empire/desks/run.ts` (`runDesk`) ✅ |
| `agent/system-prompt.ts` | **S** | `agent/prompt/system-prompt.ts` + `turn-context.ts` |
| `agent/team.ts` | **R** (padaav 1) ✅ | became `data/desks/*` + `empire/desks/registry.ts` |
| `agent/talker.ts` (untracked) | **M** + finish (padaav 0) | `engines/talker.ts` + `empire/door/` routing; needs an ADR (problem 9) |
| `tools/filesystem-tools.ts` | **S** | `tools/filesystem/*` |
| `tools/action-tools.ts` | **S** | `tools/actions/*`, `tools/web/*`; the ports go to `connectors/` |
| `tools/utility-tools.ts` | **S** | `tools/utility/*`; weather and currency go to `tools/web/` |
| `tools/mcp-client.ts`, `web-client.ts`, `command-runner.ts` | **M** | `connectors/mcp`, `connectors/web`, `connectors/shell` |
| `tools/delegate-tool.ts` | **R** (padaav 1) | `tools/agent/delegate.ts` → desk call returning a `Report` |
| other `tools/*` | **M** | their group folder |
| `providers/provider.ts` | **S** | `engines/llm/*` |
| `storage/sqlite-store.ts` | **S** | `storage/db.ts` + one repository per table group |
| `storage/memory-store.ts` | **R** (padaav 1) | `storage/memory-items.ts` + `empire/memory/*`; `looksSecret` goes to `empire/memory/secrets.ts` |
| `desktop/local-whisper.ts`, `whisper-server.ts`, `hinglish-model.ts` | **M** | `engines/stt/` (`polishTranscript` goes to `stt/polish.ts`) |
| `desktop/mac-speech.ts`, `natural-voice.ts` | **M** / **S** | `engines/tts/` |
| `desktop/speech-queue.ts`, `self-echo.ts` | **M** | `voice/` |
| `desktop/*-approval.ts`, `full-control.ts`, `change-journal.ts` | **M** | `empire/governance/safety/` |
| `desktop/mac-*.ts`, `chrome-browser.ts`, `usage-sampler.ts`, `vscode-diff.ts` | **M** | `connectors/` |
| `desktop/contracts.ts`, `validation.ts` | **S** | `main/ipc/contracts/*`, `main/ipc/validation.ts` |
| `desktop/ui-scale.ts`, `session-export.ts` | **M** | `main/windows/zoom.ts`, `app/sessions.ts` |
| `shared/voice-intents.ts`, `phrase-detector.ts`, `turn-taking.ts`, `clause-stream.ts`, `acknowledgement.ts` | **M** | `voice/shared/`; `acknowledgement` loses its `team.ts` import, so it gets desk names from data |
| other `shared/*` | **M** | `core/` |
| `app/application.ts` | **S** | `app/request.ts`, `sessions.ts`, `model-settings.ts`, `create-tools.ts` |
| `cli.ts` | **S** | `cli/*` |
| `session/`, `tasks/task-run.ts`, `config/`, `diagnostics/` | **K** for now; `task-run` is absorbed by `empire/ledger` (padaav 0) | |
| `scripts/eval-*.ts` | **M** | `evals/` with one runner; results gitignored |
| `test/*.test.ts` | **M** | mirror the new `src/` tree |

---

## 4. Order of work

### Step R: reorganise (no behaviour change)

Do this before any empire code, in small commits. After **every** commit:
- `pnpm check` and `pnpm test:desktop-ui` must pass
- `pnpm eval` and `pnpm eval:talk` must match the last results

| # | Commit | Risk |
|---|---|---|
| R1 ✅ | Add `test/architecture.test.ts` (layer rule, initially allow-listing today's violations) and a `README.md` per top-level folder | none |
| R2 ✅ | Move `shared/*` → `core/` and `voice/shared/`; fix the `shared → agent` import | low |
| R3 ✅ | Split `providers/provider.ts` → `engines/llm/*`; move STT and TTS files to `engines/` | low |
| R4 ✅ | Split `tools/filesystem-tools.ts`, `action-tools.ts` and `utility-tools.ts` into groups; move clients to `connectors/` | medium (big files, but pure moves) |
| R5 ✅ | Split `agent/agent.ts` into `loop/`, `nudges/`, `prompt/` and `describe-tool-call.ts` | medium |
| R6 ✅ (chat stays for padaav 1) | Split `main/index.ts`: `state.ts`, `windows/`, `ipc/*` (one file per feature), `services/` | medium |
| R7 ✅ (2026-12-11: one reducer store in `renderer/src/app/`, feature hooks `use*.ts`, `features/topbar/` and `features/welcome/`; `App.tsx` 1,824 → 440 lines; UI smoke test unchanged) | Split `App.tsx` into `features/*` with one reducer store; split the CSS | medium (run the UI smoke test and do a manual check) |
| R8 ✅ (2026-12-11: store, CLI, app and evals were already split; also `main/index.ts` → `ipc/chat.ts` + `services/desktop-tools.ts`, `desktop/contracts.ts` → `contracts/*`, `ollama/client.ts` → `ollama/models.ts`; tests stay flat, not mirrored) | Split `sqlite-store.ts`, `cli.ts` and `application.ts`; move the evals to `evals/`; mirror the tests | low |
| R9 ✅ (2026-12-11: shared types in `core/contracts/`; approvals, full control and change journal moved to `empire/governance/safety/`; no allow-list left) | Remove the allow-list from the architecture test: zero violations | none |

**Done when:**
- no source file is over ~500 lines
- the architecture test has no allow-list
- every folder has a README
- all checks and evals are unchanged

### Before padaav 0: decisions to record as ADRs

- **ADR-0033 Empire architecture.** Record the spec's decisions: desks plus skills, agent-as-tool, one hop, the ledger, memory access in SQL, code-owned mood, rule-based escalation and modes.
- **ADR-0034 Talker routing.** Amend "No routing by regex". Routing to the talker is allowed only as a bounded decision that always falls back to the worker when in doubt, and never blocks a task. Desk choice stays with the model (structured output).

### The padaav, mapped to modules

| Padaav | New or changed modules | Acceptance (from spec §14) |
|---|---|---|
| **0 Neev** | `engines/{talker,modes,breaker}.ts`, the Modelfiles, `empire/ledger/*` + `storage/ledger.ts`, `empire/governance/{resources,fallback}.ts`, tracing (`empire/tracing/` + `storage/traces.ts` ✅), `evals/suites/routing` ✅ | small talk first audio < 1.2 s warm; no reload in voice; honest resume after a crash; talk pass^3 ≥ 95%; routing ≥ 95% |
| **1 Pehchaan** | `data/twins/*`, `empire/twins/{identity,style,runtime,twin-ask}.ts`, `empire/door/*`, `storage/memory-items.ts` + `empire/memory/{access,write,retrieve,secrets,dates,leak-check}.ts`, `data/desks/{vishwa,khoj,yatra,kavach}`, `empire/desks/*`, `agent/verifier.ts`, renderer `features/memory` | 0 privacy leaks; twins tell-apart ≥ 90%; honesty 100%; recall ≥ 70%; Vishwa→Khoj help request end to end |
| **2 Zindagi** | `empire/twins/{mood,self}.ts`, `empire/memory/{reflect,diary,forget}.ts`, `engines/embed.ts` + sqlite-vec/FTS, scheduler service, Deep-work mode, `data/desks/{sandesh,samay,griha}`, renderer `features/{mood,ledger,identity-editor}`, `evals/suites/drift` | no-pressure 100%; new desks ≥ 80%; no secrets in diaries |
| **3 Saltanat** | `data/desks/{kosh,guru,kala}`, proactivity and wellbeing in `governance/quality.ts`, screen vision engine, more MCP connectors, image engine | all desks ≥ 80%; 30 days without identity contradictions |

---

## 5. UI: what to remove, what to change, what to add

The basis for this section:
- an analysis of today's main window (`App.tsx`, `styles.css`, the screenshot in `docs/assets/screenshots/home-models.png`)
- the owner's feedback (corner space was wasted; it must fit both the laptop and an extended monitor; a glass look like Stonic; only the twins face the user)
- the empire spec

**Step R7** only splits the code. The screen looks the same afterwards. The redesign below happens inside the padaav, one feature at a time.

### 5.1 What the window has today

- **Top bar:** app icon + wordmark, and a "Local Ollama · qwen3:14b" chip.
- **Left sidebar:**
  - an "Assistant" dropdown (Vyom/Vyomara)
  - Tasks & Activity, Approvals, Models, Permissions, Memories, History
  - a Mini Vyom toggle
  - New conversation
- **Centre:**
  - a marketing-style welcome ("Your personal AI assistant", "Tell Vyom what you need.", a paragraph, "AI Twins. One Orbit. Your Control.")
  - the orb with decorative waveform bars on both sides
  - the composer
- **Right:** one panel at a time (Models, Permissions, Memories, Activity) that pushes the chat aside.

### 5.2 Remove or demote

| What | Why | Where it goes |
|---|---|---|
| Welcome copy: kicker, headline, paragraph, tagline | It is a website hero, not an assistant. It repeats the brand and wastes the centre of the screen. | Replace with the **twin stage** (5.3) and up to 3 suggestions that depend on context (time of day, an unfinished task, today's reminders). |
| A second brand mark (icon + wordmark + tagline) | It appears twice and eats header height. | One small mark in the rail. The window title carries the name. |
| "Local Ollama · qwen3:14b" chip | Technical detail; the twins choose models. | A **health dot** (green, amber or red) plus the current mode (Voice / Deep work). Details on hover and in Saltanat. |
| "Assistant" dropdown with a chevron | A menu hides the fact that there are two people, and the door selects by name anyway. | **Two twin avatars** on the stage. Click one, or say its name. |
| Approvals as a nav destination | Approvals belong where the work happens. | Inline cards in the conversation, plus a badge on the ledger. |
| Models and Permissions in the main nav | Settings, not daily use. | One **Saltanat** page (5.3). |
| Mini Vyom toggle in the sidebar | A setting. | Saltanat → Voice, plus the menu-bar icon. |
| Waveform bars beside the orb | Decoration that duplicates the orb. | The twin avatar itself reacts to voice. |
| A fixed reading column on big monitors | The owner's "corner space barbad" complaint. | A fluid layout (5.4). |

### 5.3 Add

| Feature | What the owner sees | Padaav | Folder |
|---|---|---|---|
| **Twin stage** | Two characters side by side (Vyom blue, Vyomara violet). The addressed twin is lit and the other is dimmed. Each shows a state (listening, thinking, speaking, idle), a small **AI badge** and the live caption while speaking. In padaav 2 the mood line appears under the active twin (built 2026-12-06 as `features/mood/MoodLine.tsx` under the side-nav twin picker; moves to the stage when it exists). This is where the hologram (roadmap milestone 6) will live. | 1 (mood line: 2) | `features/twin-stage/` |
| **Door feedback** | When a name is heard, that twin lights up within 200 ms, before any reply, so the owner knows who is answering. | 1 | `features/twin-stage/` |
| **Bahi-khata drawer** | It replaces "Tasks & Activity". It shows: <ul><li>the current farmaan and its steps</li><li>which vibhaag (mantri) is working and with which hunar</li><li>help requests ("Vishwa ne Khoj se madad maangi")</li><li>budget used</li><li>owner decisions as buttons</li><li>a **Continue** button after a crash</li></ul> | 0 | `features/ledger/` |
| **Inline decision cards** | Approvals and `owner_decisions` appear in the chat at the point they arise, with the exact action shown. | 0 | `features/approvals/` |
| **Reply feedback** | 👍/👎 plus an optional note on every reply. Each 👎 becomes an eval candidate. | 0 | `features/chat/` |
| **Yaad-khana viewer** | It replaces "Memories". It has one tab per twin (Niji, About the twin, About you). Each item shows provenance: who heard it, when, and the source. The owner can: <ul><li>edit, pin and forget items</li><li>forget everything from today</li><li>export everything</li></ul> The page says plainly that the owner can open both vaults. | 1 | `features/memory/` |
| **Incognito switch** | In the composer: this conversation writes no memory. | 1 | `features/composer/` |
| **Pehchaan-patra editor** | Edit each twin's identity card and style card, with a preview line in that twin's voice. The changelog of the evolving self, with revert (built 2026-12-06: `SelfSection.tsx`). | 1 (changelog: 2) | `features/identity/` |
| **Diary** | Read or hide each twin's diary. | 2 | `features/memory/` |
| **Saltanat page** | One place for: <ul><li>**Engines:** the mode switch Voice ⇄ Deep work, and a 24 GB memory bar showing what is loaded</li><li>breaker status per engine</li><li>models (today's Models panel)</li><li>voices</li><li>permissions and full control</li><li>privacy and data</li><li>Mini Vyom</li><li>proactivity caps</li></ul> | 0 (grows each padaav) | `features/saltanat/` |
| **Onboarding** | A short first run voiced by both twins: who they are, that they are AI, privacy, and the mic test. | 1 | `features/onboarding/` |
| **Command palette (⌘K)** and shortcuts | Jump to any conversation, memory, setting or twin. | 1 | `features/palette/` |
| **Visual hub** (later) | Structured results (budgets, trip plans, comparisons) drawn as cards and charts instead of long text. | 3 | `features/visual/` |

### 5.4 Layout that fits the laptop and the extended monitor

```
┌ rail ┐┌──────────── centre ────────────┐┌─ drawer ─┐
│ Baat ││  twin stage (Vyom  ·  Vyomara)  ││ Bahi-    │
│ Bahi ││  conversation (fluid, ≤ 960px   ││ khata /  │
│ Yaad ││  text, cards may go wider)      ││ Yaad /   │
│ Itih.││  composer (incognito · mic)     ││ Saltanat │
│ Salt.││                                 ││          │
└──────┘└─────────────────────────────────┘└──────────┘
```

- **Under 1100 px (laptop):**
  - The rail shows icons only.
  - The drawer is an overlay.
  - The twin stage shrinks to a strip above the chat.
- **1100–1600 px:** the rail has labels and the drawer can be pinned.
- **Above 1600 px (external monitor):**
  - The drawer is pinned by default, so the ledger is always visible.
  - The stage is larger.
  - Cards and code blocks can use the extra width.
- `uiZoomFor` stays in place for density. Check every change with screenshots at 860, 1024, 1440 and 1920 widths.

**Rail labels.** The labels use the empire words with English tooltips:
- Baat (chat)
- Bahi-khata
- Yaad-khana
- Itihaas (history)
- Saltanat

The owner should confirm this choice on the first build.

### 5.5 Design system

- **Tokens:** move colours, glass blur, radius, spacing and motion into `styles/tokens.css`. Each twin has a colour pair (Vyom blue, Vyomara violet) for light and dark, and these are the only accent colours.
- **One glass recipe**, applied only to floating surfaces (the drawer, cards, the composer). The conversation text sits on a solid background so it stays readable.
- **Motion** only shows state (listening, speaking, working). Respect `prefers-reduced-motion`.
- **Text on screen** is always Roman Hinglish or English, never Devanagari.
- **The UI smoke test** (`pnpm test:desktop-ui`) gains checks for the twin stage, the drawer and the Saltanat page as they land.

### Working rules for every step

- Build only what the current padaav needs.
- Each new module starts with its README, its `index.ts` API and its tests, then the code.
- When a padaav finishes: fresh build, install, and the owner's real test.
- Update this file's §1 map whenever files move. It is the "where is what" index.
