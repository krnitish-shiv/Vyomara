# Roadmap: superhuman Vyom and Vyomara

The owner handed the project over on 2026-11-21: make the twins the best possible assistants, in UI and in function. This file is the working plan. Each milestone ends with `pnpm check`, plus `pnpm test:desktop-ui` (and `pnpm eval` where relevant), and a commit on `dev/version2`.

**Ground rules that do not change:**
- Local-first.
- Every side effect needs the user's approval.
- Only the twins face the user.
- Replies follow the user's language (Hinglish included).
- The prompt prefix stays static, so Ollama's cache keeps hitting (ADR-0026).

Background research:
- [research/voice-and-local-models-2026-11.md](research/voice-and-local-models-2026-11.md)
- [research/stonic-ai-teardown.md](research/stonic-ai-teardown.md)

| # | Milestone | What "done" means | Status |
|---|---|---|---|
| 1 | **Twins and inner team** | Only Vyom and Vyomara can be picked (app and CLI). A `delegate` tool hands tasks to the inner team (Khoj research, Yatra travel, Kavach Mac health, Lipi writing). Each member runs in its own context with a tool whitelist, and the cache-safe prefix is unchanged. Activity rows show "Khoj: …" progress. ADR-0029. | done (2026-11-21) |
| 2 | **Hearing** | A Hinglish-tuned whisper model option. VAD threshold, padding and minimum speech tuned. The names are biased in the prompt and fuzzy-fixed afterwards. Phantom phrases are filtered. Replies play through Web Audio so echo cancellation works and Vyom doesn't hear himself. | done; echo cancellation and barge-in added too (ADR-0030, ADR-0031) |
| 3 | **Speed** | Thinking off in voice mode. Clause-by-clause streaming TTS (done, ADR-0030). A shorter end-of-turn wait (done with word-aware pauses, about 0.9 s instead of 2.3–2.6 s; Smart Turn v3 audio model still to evaluate). Acknowledgement lines when work starts (done). Every stage is timed. Qwen3-Coder-30B-A3B and gpt-oss:20b are evaluated against qwen3:14b. | done in 3.0.0: thinking off by default, clause streaming, word-aware turn end, acknowledgement lines and spoken progress (Smart Turn v3 not evaluated) |
| 4 | **Voices** | A Maya 2 Native (MLX) sidecar with two consistent cloned character voices. Kokoro stays as the instant fallback. Samples are played to the owner before switching. | done in 3.0.0: Maya 2 sidecar (`pnpm setup:maya`), voices chosen in Saltanat (Ritvik for Vyom, Ahana for Vyomara), Kokoro and Mac voices as fallback |
| 5 | **Talker and worker** | A small, fast model answers or acknowledges within about 1 s, while the main model works and its progress is spoken. | done in 3.0.0: fast talker (ADR-0034) and Deep work mode |
| 6 | **Twin stage UI** | Glass look and responsive layout for laptop and external monitor (done, 2026-11-21). Still to do: A hologram avatar for each twin (WebGL point cloud, voice-reactive), presence modes (floating bar or notch), a sound design system, voiced onboarding, and a Visual Hub for structured answers. | partly done in 3.0.0: twin stage with the lit twin, mood line and voice-reactive orb; hologram avatar, presence modes and sound design still to do |
| 7 | **Mind** | Awareness that can speak first, with visible restraint. Memory search tuned for Hinglish (a consonant skeleton is done; FTS5 for larger stores is still to do). Memory extraction only from verified quotes. | done in 3.0.0: proactive messages under a daily cap (ADR-0037), FTS5 + embeddings with RRF, write pipeline (opt-in), diary and reflection |

## Open work (kept up to date; nothing here is forgotten)

From the owner's real test on 2026-11-21. They rated the reply quality "very bad" (it needs more than 100% improvement), listening at about 70% short of good, and said the UI wastes space in the corners.

- [x] Replies in Roman Hinglish, never Devanagari; the voice converts Hindi words itself.
- [x] Small talk never runs tools; claimed actions without a tool are sent back; tool arguments in the wrong type are fixed.
- [x] Time and date questions are looked up, not guessed.
- [x] Conversation eval with the owner's real requests (`pnpm eval:talk`). Results so far:
  - qwen3:14b: 7/8 passed, about 2 s per warm reply, 47 s cold, weak Hinglish.
  - qwen3.6-27b: 8/8 passed, good Hinglish, about 7 s per warm reply, 95 s cold.
- [ ] **Model choice.** Qwen3-Coder-30B-A3B is imported as `vyom-deep` for Deep work (3.0.0); still run `eval:talk` and `eval` on it (and gpt-oss:20b) before changing the default worker. Goal: Hinglish as good as qwen3.6-27b at qwen3:14b speed or better.
- [ ] **Cold first reply** (47–95 s). Shrink the ~8k-token fixed prompt (tool descriptions), keep the model loaded longer than 30 minutes, and give a spoken acknowledgement during the wait.
- [x] **Listening.** A turn spoken in pieces is transcribed again as one recording at the end (+~0.35 s), so whisper hears the whole sentence.
- [x] **UI corner space.** Outer margin 18–24px → 6px, corners 18 → 12px, no width cap.
- [x] **Voices.** Maya 2 Native sidecar with Kokoro as fallback; the owner chose Ritvik (Vyom) and Ahana (Vyomara), changeable in Saltanat.
- [ ] **Talker/worker (milestone 5).** A small fast model for instant replies while the main model works.
- [ ] **Twin hologram (milestone 6).** Design it with the owner and attach it to the orb.
- [ ] **Awareness (milestone 7).** The twin can speak first, with visible restraint.
- [ ] Rebuild and install after each batch so the owner can test.

## The empire: build spec v1 (2026-11-22, after outside research)

**The build reference is now [empire-spec.md](./empire-spec.md); the code layout, UI plan and work order (reorganise first, then padaav 0–3) are in [code-organisation.md](./code-organisation.md).** It wins over the older notes below wherever the two disagree. The diagram is `docs/empire-design.html` (kept only in the repo).

What the research changed:
- **Desks, not member agents.** Each of the 10 teams is one desk: a static brief plus about 6 skills that load on demand. The old members become skills.
- **Subagents only in three cases:** sweeps, big reads and clean-context verification.
- **Desks are tools that return structured reports.** The twin always speaks.
- **Help requests** are a structured field in the report. Code schedules them, one hop only.
- **A task ledger and a progress ledger** in SQLite, with budgets, stall-based replanning and resume.
- **One memory table** with owner, visibility and secret fields enforced in SQL before search. Every item has provenance, and deletes cascade.
- **Mood numbers are owned by code.** The model only classifies events.
- **Escalation to the bigger model is rule-based.**
- **Modes:** voice + work (14B worker, 4B talker, STT, TTS, ≈18.7 GB) and Deep work (Qwen3-Coder-30B-A3B).
- **Ollama:** contexts are pinned, the KV cache is q8 and flash attention is on.
- **Circuit breakers per engine.**
- **Evals with pass^3,** including a privacy-leak suite (gate: 0 leaks), a persona-drift suite and a no-pressure suite.
- **Every phase has acceptance criteria.**

## The empire (target architecture, 2026-11-22)

The owner asked for the whole "empire" to be built the way Claude judges best. Diagram: `docs/empire-design.html` (kept only in the repo). The twins are two separate people, each with their own Self (identity, memories, mood, life). The work machine under them is shared: their minds, services, eight departments, engines, and connectors.

```
Aap
 └─ Vyom · Vyomara (the only faces; one brain, two personalities)
     └─ Twin Brain: intent · planner · router (agent + model) · task manager · progress reporter
         └─ Shared services: memory · knowledge (file index) · awareness · skills · scheduler · safety
             └─ Departments (one level deep, small toolboxes):
                  Engineering · Research · Life · Mac & Ops · Communication · Creative · Finance · Learning
                 └─ Engines: model router · fast talker · worker · vision · STT · TTS (local; cloud only if chosen)
                     └─ Connectors: Mac apps · browser · VS Code · GitHub · files · MCP · mail · WhatsApp · calendar
```

**Build order:**
- **Phase 1, foundation.**
  - Model router and a fast talker model.
  - A task manager that runs several jobs in parallel.
  - Spoken progress updates during long jobs (done, 2026-11-22).
  - Memory of past conversations, not just facts.
- **Phase 2, reach.**
  - A knowledge index of the owner's files.
  - A scheduler for reminders and routines.
  - A Communication department (mail, WhatsApp, calendar drafts, sent only after review).
  - A reviewer and tester in Engineering.
- **Phase 3, alive.**
  - Proactive awareness.
  - A skills library.
  - Creative, Finance and Learning departments.
  - Screen vision.

### Final design (2026-11-22, approved direction)

- **Selective conversation.** Whoever is called answers, and only they. "Vyomara, …" gets Vyomara; "Vyom, …" gets Vyom. With no name, the twin already in the conversation answers. The other twin never speaks out of turn and never joins in.
- **Two people.** Each twin has their own Self: identity, personality, voice, heart, opinions, life, relationships, growth, and their own mind.
- **Three kinds of memory per twin:**
  - a private vault (own diary and feelings, plus what the owner told only that twin, e.g. "Vyom ko mat batana"), which even the other twin cannot read
  - a record about each other (profiles, habits, who did what for the owner), which both know
  - shared facts about the owner, which both know
  - Secrets (passwords, OTP, cards, Aadhaar, PAN) are never stored.
- **The twin bond.** A twin may quietly ask the other twin while working, but still answers in their own voice.
- **The shared house:**
  - Empire rules: safety, privacy, quality loop, resource manager (fitting 24 GB), fallback.
  - Services: profiles, knowledge index, awareness, skills, scheduler.
  - Eight skill packs: departments that are light (a brief plus tools, loaded on demand).
  - Engines and connectors.
- **Build order:**
  - Phase 0, foundation: fast talker, model router, resource manager, fallback, quality loop.
  - Phase 1, identity: profiles, the three memories with privacy, the twin bond.
  - Phase 2, life and reach: heart, diary, opinions, task manager, knowledge index, scheduler, Communication pack, tester and reviewer.
  - Phase 3, empire: growth, proactive behaviour, Creative, Finance and Learning, screen vision.

### The ten teams (2026-11-22, chosen from a whole life rather than from today's code)

| # | Team | Lead | Members |
|---|---|---|---|
| 1 | Engineering | Vishwa | Architect, Coder, Debugger, Tester, Reviewer, DevOps |
| 2 | Research | Khoj | Web researcher, Fact-checker, Librarian, Summarizer, Analyst, News |
| 3 | Communication & Writing | Sandesh | done in 3.0.0: thinking off by default, clause streaming, word-aware turn end, acknowledgement lines and spoken progress (Smart Turn v3 not evaluated) |
| 4 | Planner | Samay | done in 3.0.0: Maya 2 sidecar (`pnpm setup:maya`), voices chosen in Saltanat (Ritvik for Vyom, Ahana for Vyomara), Kokoro and Mac voices as fallback |
| 5 | Money | Kosh | done in 3.0.0: fast talker (ADR-0034) and Deep work mode |
| 6 | Home & Health | Griha | partly done in 3.0.0: twin stage with the lit twin, mood line and voice-reactive orb; hologram avatar, presence modes and sound design still to do |
| 7 | Travel | Yatra | done in 3.0.0: proactive messages under a daily cap (ADR-0037), FTS5 + embeddings with RRF, write pipeline (opt-in), diary and reflection |
| 8 | Learning & Career | Guru | Teacher, Language coach, Practice, Courses, Career, Interview |
| 9 | Creative & Media | Kala | Designer, Editor, Slides, Music, Photos, Social |
| 10 | Devices & Security | Kavach | Mac health, Operator, Files, Backup, Security, Smart devices |

**Growing the teams:**
- Add a member to an existing team first.
- Split a team once it has more than 7 members, or once it is doing two different kinds of work.
- Likely later teams: Legal & Documents, Family & Kids, Business.

**When one team needs another:**
- **Small needs:** every team has a common toolkit (quick web search, read a page, the time, a calculator) and handles small needs itself.
- **Big needs:** the team sends a help request to the twin's mind. The router or task manager hands it to the right team, and the answer goes straight back to the team that asked. The owner is not interrupted; it only shows in the step list.
- **Limits:**
  - Teams never call each other directly.
  - A helper never forwards the request to a third team; only one hop is allowed.
  - A helper sees only the request, never a twin's private vault.
