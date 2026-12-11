# Vyomara Architecture

## Status

Current as of version 3.0.0 (the Saltanat release). The agent loop is the one
of [ADR-0015](./adr/0015-coding-agent-loop-and-approved-actions.md); the
"empire" around it (twins, desks, ledger, memory, governance) is
[ADR-0033](./adr/0033-empire-architecture.md) and
[empire-spec.md](./empire-spec.md). Where code lives in detail:
[code-organisation.md](./code-organisation.md).

The desktop app and the CLI share one agent that works like a coding agent:

- It loops over model calls and tools until the task is done.
- It discovers projects without manual selection.
- It reads, searches, and edits code through reviewed proposals.
- It runs shell commands and opens apps and web pages. Each step asks for
  approval, unless the owner has turned on full control
  ([ADR-0032](./adr/0032-full-control.md), on by default in the desktop); even
  then, deletions, quitting an app, dangerous commands and Shortcuts runs
  still ask.

Only two assistants face the user: the twins Vyom and Vyomara. Behind them,
ten desks (Vishwa, Khoj, Sandesh, Samay, Kosh, Griha, Yatra, Guru, Kala,
Kavach; cards and skills in `data/desks/<id>/`) do specialist work as bounded
sub-runs of the same agent loop, reached through the `delegate` tool. A
further desk, Badal, exists only when the opt-in cloud helper is on.

The desktop adds:
- live step activity and the Bahi-khata drawer (ledger, traces);
- diff-based review cards;
- History, Yaad-khana (memory), Pehchaan (identity cards) and the Saltanat
  page (engines, breakers, voices, privacy);
- a Models panel for choosing or downloading Ollama models and switching the
  work mode;
- offline voice input and spoken replies.

Later sections still contain some MVP-era phase notes. Where they conflict
with ADR-0015, ADR-0033 or [the product direction](./product-direction.md),
those documents win.

## Architecture at a glance

Vyomara is a single-process modular monolith. One agent loop serves the
answering twin; desks and helpers (explorer, verifier) are further runs of the
same loop with their own tool whitelist and budget, not separate services. UI,
provider, storage, and tool implementations sit behind narrow interfaces.
There is no automatic cloud fallback (the Coarena cloud helper of
[ADR-0035](./adr/0035-opt-in-cloud-helper.md) is opt-in and off by default) and
no direct, unreviewed filesystem mutation. Shell commands, app launches, and
web pages exist only as approval-gated actions; full control answers some of
those approvals automatically.

```mermaid
flowchart TD
    User[User]
    UI[CLI and React renderer]
    Preload[Restricted Electron preload bridge]
    Main[Electron main process]
    Session[Session and request coordinator]
    Empire[Empire: door, ledger, twin memory, desks, governance]
    Agent[Agent loop]
    ProviderPort[Model provider interface]
    Ollama[Local Ollama adapter]
    ToolRegistry[Tool registry and schemas]
    Policy[Policy and approval gateway]
    Tools[Filesystem tools and approved actions]
    Roots[Machine scope with protected-path exclusions]
    Store[Local persistence interface]
    History[Session history]
    Memory[Twin memory and task ledger]
    Audit[Diagnostic and audit sink]

    User --> UI --> Preload --> Main --> Session --> Empire --> Agent
    Main --> Preload --> UI
    Policy --> UI
    UI --> Policy
    Agent --> ProviderPort --> Ollama
    Ollama --> ProviderPort --> Agent
    Agent --> ToolRegistry --> Policy --> Tools --> Roots
    Tools --> Policy --> Agent
    Session --> Store
    Store --> History
    Store --> Memory
    Session --> Audit
    Agent --> Audit
    Policy --> Audit
    Tools --> Audit
```

Both hosts (Electron main and the CLI) compose the same request service
(`src/app/application.ts`). They differ only in how approvals are shown:

- **Desktop:** cards sent over a typed preload bridge.
- **CLI:** terminal prompts that print a diff.

Each request (`src/app/request.ts`) works like this:
1. It opens or continues a stored session and a task row in the ledger
   (`tasks.db`).
2. The door (`src/empire/door/`) picks the twin who answers: the one called by
   name, else the twin already in the conversation. Self-harm talk gets a
   fixed safety reply with helplines and no model call
   (`src/empire/governance/crisis.ts`).
3. Small talk may go to the fast talker model
   ([ADR-0034](./adr/0034-talker-routing.md)); everything else goes to the
   worker.
4. It builds the tool registry with the host's approval ports
   (`src/app/create-tools.ts`).
5. It runs the agent loop (`src/agent/loop/run.ts`) under a resource
   governor (time and tool-call budget, loop and stall stops).

The agent's system prompt (`src/agent/prompt/system-prompt.ts`) holds the
machine environment (home directory, project folders) and the working rules
for the tools that are actually available. It stays identical for a whole
conversation, so Ollama's prompt cache keeps hitting
([ADR-0026](./adr/0026-cached-prompt-and-built-in-web-search.md)). Per-turn
facts travel with the user's message (`buildTurnContext`): which twin answers
with its identity card, evolving self and mood, the date, the active project
and its git state, project instructions, the memories that twin may read, and
the skills the owner taught.

Before each model call, history is fitted to the context budget
(`src/agent/context.ts`). Every reply ends with a verified-actions list built
from tool results. Before a reply is shown or spoken, it is checked so a
secret kept from this twin never leaks
([ADR-0036](./adr/0036-check-before-speak.md)).

The Ollama endpoint is loopback-only. The model can be chosen in the desktop
Models panel (stored in local app settings), with `--model` on the CLI, or
with `VYOM_OLLAMA_MODEL`. The work mode (Voice + work, or Deep work with
`vyom-deep`) is switched in the Models panel or with `VYOM_MODE` in the CLI.

## Components and boundaries

| Component | Responsibility | Must not do |
|---|---|---|
| Text interaction adapter | Accept user input; display state, response, errors, and approval requests. | Call a model or tool directly. |
| Electron preload bridge | Expose narrow, typed chat/status/cancel/activity/history/speech IPC methods. | Expose `ipcRenderer`, Node APIs, filesystem, provider, or tool objects. |
| Electron main process | Compose the existing application service and validate renderer IPC. | Bypass the agent, tool executor, policy gateway, or local-provider checks. |
| Session coordinator | Own one session lifecycle, turn ordering, cancellation, and history boundary. | Treat transient context as durable memory. |
| Agent loop | Loop: send history + tools to the model, execute requested tool calls, feed results/errors back, stop on a final answer, a step limit, or a governor stop; nudge stalled models; report verified actions. | Grant permissions, bypass approvals, or claim actions no tool result confirms. |
| Empire (`src/empire/`) | The door (which twin answers), desks (`delegate`, one-hop help requests, verifier for Vishwa), task ledger and budgets, twin memory with per-twin access in SQL, mood and identity, governance (resources, fallback, escalation, crisis reply, wellbeing, proactive gate, cloud privacy wall), tracing, scheduler, file knowledge index. | Let a model set its own budget, mood numbers, escalation, or memory access. |
| Provider interface | Define normalized request, response, cancellation, and error contracts. | Expose provider-specific objects to agent or tools. |
| Ollama adapter | Translate the provider contract to the selected local Ollama-compatible API/model. | Silently contact a remote provider or decide policy. |
| Tool registry | Resolve stable tool names, validate input/output schemas, classify effects, and enforce limits. | Allow unknown or model-invented tools to execute. |
| Policy/approval gateway | Check identity, scope, permission, and approval before any side effect; deny by default. | Let model output or a tool self-authorize. |
| Filesystem tools | Name/glob and content search, tree/list, ranged reads; stage edits/creations/deletions for explicit review; enforce protected paths and symlink containment. | Apply an unreviewed change, traverse a symlink, or return unbounded content. |
| Action tools | `run_command`, `open_application`, `open_url`, and the Mac connectors (`mac_apps`, `draft_message`, `open_maps`, `shortcuts`, mail, planner, …): validate, show the exact action, and run only after approval (per action, a standing grant, or full control); bound command output and time. | Run, launch, or open anything without an approval path, open non-http(s) URLs, send a message or mail, or run a Shortcut without asking. |
| Persistence interface | Separate session history from memory and expose inspect/review/delete operations. | Promote conversation into durable memory unless the user asked (`remember`) or turned on `VYOM_MEMORY_AUTOWRITE` (off by default); store secret-looking text. |
| Audit sink | Record bounded, structured operational events with redaction. | Store secrets or full sensitive prompts/file contents by default. |

These are logical boundaries within one process, not separate services.

The desktop renderer runs with context isolation, sandboxing, disabled Node
integration, and web security. It renders assistant Markdown with a small
React renderer (no HTML injection). No remote
font or renderer-side provider request is used.

## Request and tool flows

### User request to response

1. The interaction adapter validates basic input and starts or resumes one
   session.
2. The session coordinator records the turn according to the selected history
   policy and exposes a cancellable request state.
3. The primary agent sends a normalized request through the provider
   interface. The selected local adapter communicates with Ollama.
4. The provider response is parsed and validated as untrusted data. A normal
   answer is returned to the user; a tool proposal proceeds through the
   registry and policy flow below.
5. Session outcome and safe diagnostic metadata are recorded. Provider
   failures, timeouts, invalid output, and cancellation produce explicit
   states, never success-shaped fallbacks.
6. Each request has a task ID and run ID. Structured events distinguish task
   creation/state transitions, model-requested tools, executor invocation,
   execution start after validation and policy authorization, validated
   completion, failure, and bounded correction. Correlation metadata and
   output size are recorded; prompts, argument values, and tool results are
   not included in ordinary activity logs.

### Tool execution

1. The agent proposes a tool name and structured arguments; it cannot invoke a
   function by emitting arbitrary code.
2. The registry rejects unknown names, validates arguments, and applies
   per-tool timeout/output limits and effect classification.
3. Policy checks the effect:
   - `read` and `propose` are always allowed.
   - `shell`, `launch`, and `network` are allowed only when the host supplied
     approval ports.
   - Raw `write`/`delete` effects are always denied.

   Proposal and action tools wait for the user to approve each exact action.
   A standing grant ([ADR-0017](./adr/0017-standing-permissions.md)) or full
   control ([ADR-0032](./adr/0032-full-control.md),
   `src/empire/governance/safety/full-control.ts`) can answer that approval
   instead; deletions (typed `DELETE`), quitting an app, dangerous commands,
   and Shortcuts runs always ask.
4. The tool executes with least privilege. Filesystem paths are resolved and
   checked against allowed roots, including symlink targets, at the point of
   access.
5. The registry validates and bounds the result before returning it as
   untrusted data to the agent. Policy outcome and tool identity/outcome are
   auditable without logging sensitive content by default.
6. Cancellation, timeout, invalid data, or denial stops the flow; no
   subsequent tool starts after cancellation.

## Provider and Ollama boundary

The agent depends on a provider port, not Ollama SDK/API types. Its contract
must carry normalized messages, model selection/configuration, bounded
responses, cancellation, and typed errors. An adapter owns Ollama transport,
serialization, endpoint/model compatibility, and local availability errors.
No automatic cloud fallback is allowed. The only remote engine is the
OpenAI-compatible Coarena helper (`src/engines/llm/openai-compat.ts`). It
needs `COARENA_API_KEY`, and then `VYOM_CLOUD_HELPER=coarena` in the CLI or
the owner's Cloud helper switch in the desktop; it runs only behind the
privacy wall
(`src/empire/governance/privacy.ts`). Each engine has a circuit breaker
(`src/engines/breaker.ts`); an unreachable call is retried once, and Deep work
falls back to the normal worker.

The adapter uses Ollama `/api/chat`:
- It streams in the desktop and makes plain requests in the CLI.
- It always sends `options.num_ctx`.
- It sends `think: false` to thinking-capable models unless
  `VYOM_OLLAMA_THINK=true`.
- It merges tool calls spread across stream chunks.
- It can list and pull models for the Models panel.

The default worker model is `qwen3:14b`, tested with Ollama 0.40.13 (see
[the Ollama guide](./ollama.md)); the default talker is
`qwen3:4b-instruct-2507-q4_K_M`, the Deep-work model is `vyom-deep`, and the
optional embedder is `qwen3-embedding:0.6b`. Tool definitions come from
registered tools; structured assistant tool-call and tool-result
messages stay in the temporary session. No provider framework or SDK has been
added.

## History and retained local data

Session messages live in the main SQLite database (`vyomara.sqlite`); the
twins' memory lives in its own database (`memory.db`), one table with owner,
visibility and secret fields whose access rule runs in SQL before any search
(memories from 2.0.0 are imported once). Other local databases hold the task
ledger (`tasks.db`), traces (`traces.db`), mood and evolving self
(`twin-state.db`), reply feedback (`feedback.db`), the scheduler
(`schedule.db`) and the optional file knowledge index (`knowledge.db`). See
[src/storage/README.md](../src/storage/README.md).

The CLI creates a new session or resumes one by ID. User prompts, assistant
replies, tool calls, and returned tool data are persisted after a run,
including failed runs where possible. History may contain private filesystem
data and is retained until explicit deletion. Memory is written when the user
asks (`remember`), or after each turn by the write pipeline when
`VYOM_MEMORY_AUTOWRITE` is on (off by default); secret-looking text (passwords,
OTPs, card, Aadhaar and PAN numbers) is never stored, and Incognito
conversations write none. The memories a twin may read are retrieved per turn
and placed in the turn context.

The accepted [ADR-0005](./adr/0005-persistence.md) selects the built-in Node
SQLite API, local user-only permissions, and retention until explicit
deletion. The databases are not application-encrypted. Desktop History
supports individual conversation export and deletion; Yaad-khana lists each
twin's memories with their provenance and supports pin, edit, forget, forget
today, and export. The storage layer can back up and restore the main
database, but neither the desktop nor the CLI exposes that yet. macOS
FileVault is recommended; operating-system backups may include the databases.

## Trust boundaries and failure handling

- **User input, provider output, tool input/output, file content:** untrusted;
  validate structure and size at each boundary.
- **Policy gateway:** sole authorization point for tools and all future
  side effects; fail closed if permissions or approval state cannot be
  established.
- **Filesystem:** machine-wide access (desktop and CLI) remains under the
  logged-in user's OS permissions and excludes system/credential paths;
  `VYOM_ALLOWED_ROOTS` narrows it. Traversal/symlink defenses are mandatory.
- **Network:** local Ollama is the model provider. No silent remote fallback
  or undisclosed content transfer; the cloud helper is opt-in, disclosed, and
  behind the privacy wall.
- **Secrets and diagnostics:** no secrets in source control or ordinary logs;
  avoid prompt/file-content logging by default.
- **Execution:** bound request duration, tool duration/output, agent
  iterations, concurrency, and resource use; cancellation propagates through
  provider and tool boundaries.
- **Failures:** surface typed, actionable errors; preserve completed safe
  work; re-check policy on retry; never turn a failed or cancelled operation
  into a success.

## Source layout

```text
src/
  agent/
    loop/               # run.ts (the model/tool loop), turn, summary, hooks, verified actions
    nudges/             # reply/prompt heuristics and their nudge texts
    prompt/system-prompt.ts  # static system prompt and the per-turn context
    context.ts          # fit history into the model's context budget
    subagents.ts verifier.ts  # explorer; clean-context verifier
  app/                  # request service shared by desktop and CLI (application.ts re-exports):
                        # request, talker, providers, modes, ledger, farmaan line, skills, jobs
  cli.ts cli/           # terminal chat/REPL with diff and y/N approvals
  config/               # validated environment configuration
  core/                 # pure helpers (text, Hinglish, persona), renderer-safe;
    contracts/          # shared types: tool failure, schemas, ports, approvals
  connectors/           # mac/, chrome.ts, vscode/, mcp/, web/, shell/ (the outside world)
  desktop/              # IPC contracts (contracts.ts + contracts/*.ts), validation, export
  empire/
    door/ twins/        # who answers; identity, mood, self, routine
    desks/              # desk registry, runs, reports, help requests, taught skills, cloud desk
    ledger/ memory/     # task ledger and budgets; twin memory, write pipeline, diary
    governance/         # resources, fallback, escalation, crisis, wellbeing, proactive, privacy
      safety/           # approvals, full control, change journal (undo)
    knowledge/ tracing/ scheduler/
  engines/              # llm/ (provider port, Ollama, cloud), stt/, tts/, talker, modes,
                        # breakers, embedder, image engine
  main/                 # Electron main: index.ts (boot), ipc/ (chat.ts, …), services/, windows/
  preload/              # typed window.vyomara bridge
  renderer/src/         # React UI: app/ (store, refs), features/*, ui/App.tsx, styles/
  session/ tasks/       # in-memory session and task-run lifecycle events
  storage/              # SQLite stores (sessions, memory, ledger, traces, schedule, …)
  tools/
    contracts.ts executor.ts policy.ts default-tools.ts
    filesystem/         # discovery, search, ranged reads, reviewed changes
    actions/            # run_command, open_application, open_url, browser
    web/ utility/ git/ mcp/ system/ problems/ vscode/ knowledge/
    mail/ planner/ mac-apps/ messages/ maps/ shortcuts/ image/
    agent/              # update_plan, remember, explore, delegate, ask_twin, skills
  voice/                # wake, turn-taking, phrases (shared/), speech queue, self-echo
data/                   # twins/ (identity cards, routines), desks/<id>/ (desk.json, skills)
evals/                  # pnpm eval and the eval:* suites (need Ollama)
test/                   # node:test suites
```

## MVP implementation sequence

This is the original planning sequence, not a checklist of pending work.
Phases 1–9 implemented the core contracts and validation, policy and executor,
Ollama adapter, bounded agent/task lifecycle, filesystem tools, and local SQLite
history with separately managed explicit memory. Phase 10 started the desktop
interaction layer. Since then memory context injection, app packaging
(`pnpm package:mac`), session browsing (History), voice, and model-backed
evaluation suites (`pnpm eval`, `pnpm eval:*`) have shipped; the empire work
of version 3.0.0 follows the phases in [empire-spec.md](./empire-spec.md).
User-facing allowed-root management is still future work.

1. **Resolve Proposed choices** affecting public interfaces: runtime/language,
   text interface, Ollama compatibility target, persistence/privacy policy,
   configuration, diagnostics, test runner, and macOS baseline.
2. **Core contracts and validation:** normalized errors, request cancellation,
   schemas, size/time/iteration limits, and deterministic test fixtures.
3. **Policy and tool boundary:** fail-closed policy, approval state model,
   filesystem scope, and traversal/symlink security tests.
4. **Provider port and local adapter:** fake-provider contract tests first,
   then Ollama compatibility tests with no remote fallback.
5. **Session coordinator and primary agent:** one turn at a time, bounded
   orchestration, typed tool proposals, cancellation, and visible failures.
6. **Persistence only after decision:** implement separate history and
   explicit-memory interfaces plus retention/deletion tests using the
   selected storage design.
7. **Text interaction adapter and composition root:** connect modules, present
   status/errors, and permit explicit root configuration/revocation.
8. **End-to-end safety/evaluation:** adversarial tool-content fixtures,
   path-boundary tests, provider failure tests, repeatable agent evaluations,
   and documented manual checks on the supported Mac baseline.

Dependencies between modules: core contracts precede adapters; policy and
tool validation precede agent tool use; provider and session contracts precede
agent integration; persistence policy precedes durable writes; end-to-end
evaluation follows composition.

## Open decisions requiring user input

The following remain unresolved and are not silently treated as approved:

- Approval presentation and scoping are settled by ADR-0015 (per-action
  cards), ADR-0017 (standing grants), ADR-0018 (spoken approvals) and
  ADR-0032 (full control); whether more command kinds should get standing
  grants is still open.
- Decide secret injection if a credential-bearing provider is proposed
  (Accepted ADR-0008 defers that future choice; the opt-in cloud helper reads
  `COARENA_API_KEY` from the environment and never saves or shows it).
- Select diagnostic retention/rotation and any opt-in content logging
  (Accepted ADR-0009).
- Define model-evaluation corpus/criteria and benchmark environment
  (Accepted ADR-0010).
- Set minimum macOS version, packaging/distribution, and confirm whether
  Node.js `>=22.22.1` is the production runtime baseline (Accepted ADR-0011).
- Define user-facing allowed-root selection, display, and revocation. By
  default the agent may reach the whole machine under the current OS user,
  minus protected system and credential paths; `VYOM_ALLOWED_ROOTS` narrows
  that to a list of folders. No durable, UI-managed root configuration
  exists.

See the [ADR index](./adr/README.md) for all recorded decision statuses.
Phase 2 requirements retain their original pre-implementation questions as
historical requirements context; this list reflects the current status.
