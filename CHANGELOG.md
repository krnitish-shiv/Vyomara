# Changelog

All notable changes to Vyomara are listed here. Versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Interface
- **The twins' portraits**: Vyom (blue) and Vyomara (violet) as faceless
  spirits of light in the empire's style (a gold
  filigree collar and the orbit seal on the shoulder; prompts in
  `docs/twin-portraits.md`). They stand in the empty space above the welcome
  intro, over the two ends of the "Your personal AI assistant" line (the intro
  and orb do not move) and small beside the header orb in a
  conversation. Black is turned into transparency so they float; only their hair
  flows (the face, collar and seal stay still) and faint motes of light rise; the speaking twin quickens and glows brighter, the other waits dimmed.
  The twin you call by name lights at once; click one to talk to it.
- **The sidebar is a chip for every page**, no section labels, and each opens
  in the right panel: Activity (with a count, and a jump to the card, while
  approvals wait), Conversations,
  Memory, Twins, Models, Permissions, Settings; the Mini switch and New
  conversation stay at the bottom, as before. The assistant picker (Vyom or
  Vyomara) stays at the top; a twin can also be picked by clicking it in the
  header.
- **Settings is only what has no other place**: Engines (Ollama health, the
  mode, memory held by models; breakers folded under Advanced), Voices,
  Proactive messages, Privacy and Replay the introduction. The links to
  Models, Permissions, Twins and Memory and the second Mini switch are gone
  (the sidebar has them).
- The Activity chip shows Activity: it closes whichever page is open (it used
  to only light up), and it is highlighted whenever Activity is showing.
  Escape now closes Settings too.
- Work an earlier run left unfinished is offered in the Activity panel
  (Continue or dismiss) instead of a banner over the chat.
- **Conversations** (the former History) groups by **project** (the folder a
  conversation worked in, recorded automatically; chips to filter), shows
  pinned conversations first, then by day, and each can be pinned, renamed in
  place or deleted. The database moves to version 4 (project, pin and name per
  conversation); older databases migrate on start.
- The whole interface is in English. The internal names
  (Baat, Bahi-khata, Yaad-khana, Pehchaan, Itihaas, Saltanat) are gone from
  the screen. Conversations stay in the language you speak; the twins' spoken
  lines stay Hinglish.
- A twin's mood is shown, labelled, in the Twins panel instead of on the main
  screen.
- The two twin cards above the chat are gone: the conversation gets the whole
  space, and the twin is chosen in the sidebar (or by calling it by name).
- The model chip in the header shows the model and work mode again and opens
  Models.
- Activity is calmer: one card for the current task (with Stop), only real
  tool steps, voice status only when it needs you, and traces folded away.
- The unfinished-task banner no longer covers the conversation, panel titles
  no longer show a focus box, and Memory's three views fit on one row.
- The **Mini Vyom** switch is back at the bottom of the sidebar (it is also in
  Settings).

## [3.0.0] — 2026-12-11

The Saltanat (empire) release: the twins are two separate people with their
own memory, mood and daily life, and behind them ten desks do the work. See
`docs/empire-spec.md` and `docs/empire-design.html` (v10) for the design.

A major version because the architecture changed underneath: the inner team
became ten desks with skills, memory moved to one table with per-twin access
(old memories are imported once), the twins now act on their own within caps
(proactive messages, wellbeing hints), and new connectors reach Notes,
Contacts, Music, Photos, WhatsApp, Slack, Maps and Shortcuts. Settings and
data from 2.0.0 carry over.

### Empire
- **Ten desks** behind the twins: Vishwa (engineering), Khoj (research),
  Sandesh (writing and messages), Samay (planner), Kosh (money), Griha (home
  and health), Yatra (travel), Guru (learning and career), Kala (creative),
  Kavach (devices and security), each with six skills. A desk can ask another
  for help once; Vishwa's code is checked by a verifier before it reports.
- **Bahi-khata**: every farmaan has a ledger with budget, progress checks,
  loop stops and resume after a crash. Up to five farmaans can now wait in a
  line while one runs; each shows its place and can be cancelled.
- **Teach a skill once**: "jab main bolun 'office mode' …" is saved, after
  your approval, as a skill the twin or a desk uses again (Yaad-khana → Hunar;
  ADR-0040).
- **Twins as people**: identity cards (Pehchaan), mood with a cause that fades
  (dil), an evolving self with a changelog, a nightly diary, a daily routine
  (now part of each turn), and weekly "about the owner" and "about my twin"
  summaries. Secrets told to one twin never reach the other (checked before
  anything is shown or spoken).
- **Safety and wellbeing**: a fixed reply with Indian helplines for self-harm
  talk, gentle hints after long screen time or late at night, proactive
  messages only under a daily cap, and no-pressure goodbyes (ADR-0037).
- **New connectors**: Notes, Contacts, Music and Photos (`mac_apps`);
  WhatsApp and Slack drafts that you send yourself (`draft_message`); Apple
  Maps (`open_maps`); your Shortcuts, for HomeKit devices, asking every time
  even in full control (`shortcuts`, ADR-0039); Mail inbox and drafts; Calendar
  and Reminders; reading the screen; making images (optional).
- **Engines**: a fast talker for small talk, work modes (Voice + work, Deep
  work with Qwen3-Coder-30B as `vyom-deep`), pinned contexts
  (`pnpm setup:modelfiles`, which now also takes a local GGUF), circuit
  breakers and fallbacks, and an optional cloud helper that is off by default.
- **Saltanat page** for engines, memory use, breakers, voices and privacy;
  traces of every request with token counts and prefill time.
- An empty or unreadable model reply is retried with a short nudge instead of
  failing the request.

### Voice
- New **Hinglish** speech model (Models panel → Voice, or `pnpm setup:hinglish`):
  hears Hindi and mixed Hindi-English speech correctly, in Roman letters, and
  about five times faster than before. Used automatically once installed (ADR-0030).
- Spoken replies start while they are still being written: the first words
  come in about half a second instead of after the whole answer.
- "Vyomara" and "Vyom" are recognised far more reliably (from 16 to 29 of 33
  test clips across nine voices), and the twin you call by name answers;
  switching twins no longer re-reads the prompt.
- A request spoken with pauses is transcribed again as one recording, so
  words cut at the pauses come out right.
- The twins no longer hear themselves: the microphone stays muted while they
  speak and for 0.6 s after, and anything heard that matches what the twin just
  said is dropped. Talking over the twin to interrupt is off for now (press the
  orb); their voice plays inside the app, ready for it (ADR-0031).
- During long jobs the twins give a short spoken update about every 9 s
  ("Yatra abhi mausam dekh rahi hai", "Abhi command chala raha hoon").
- The twins say a short line the moment they start working ("Khoj ko de rahi
  hoon", "Ek second, dekh raha hoon"), so you never wait in silence.
- Your turn ends sooner when the sentence sounds finished and waits longer
  when it trails off ("…aur", "…ki"): about 0.9 s from your last word to the
  request instead of 2.3–2.6 s.
- Misheard names ("Vyaanm", "Vivaara", "vio mara") are corrected to Vyom and
  Vyomara, and phrases whisper invents from silence ("Thanks for watching")
  are dropped.
- Natural local voice (Kokoro): run `pnpm setup:voice` once; replies are then
  read by a natural female (Vyomara) or male (Vyom) voice, including Hindi,
  with the system voice as automatic fallback (ADR-0028).
- Speech recognition now runs with voice-activity detection and non-speech
  suppression, so noise no longer turns into invented words.

### Interface
- Frosted-glass look: translucent panels over a slow blue-violet aurora.
- Fits every screen: on an external monitor the whole interface grows with
  the window (up to 1.75×) and returns to normal on the laptop screen; narrow
  windows turn the task panel into a drawer, and very narrow ones show the
  navigation as a row of icons. Small labels are easier to read.
- **Pehchaan** (side navigation → Identity cards): edit each twin's identity
  card (age feel, backstory, values, strengths, tastes, way of talking,
  example exchanges), see exactly what the twin reads, save or reset to the
  default. The next message uses it; name, voice and honesty rules stay fixed.

### Memory
- Memories that match what you ask come first, however they are spelled
  (Roman Hinglish, Devanagari, or English: "dukaan" finds "दुकान").
- One-time codes, card numbers, Aadhaar and PAN numbers, and Hinglish
  phrasing like "mera otp 482913 hai" are never remembered; addresses with a
  postal PIN code still are.
- Optional index of your own notes, PDFs and Word files (`VYOM_KNOWLEDGE_FOLDERS`,
  off by default): built on this Mac while it is idle, searched with
  `search_my_files` by the twins and the Khoj and Guru desks (ADR-0041).

### Replies (from the owner's first real test)
- **Full control** (on by default, Permissions): the twins search, open, run
  commands, and edit files without asking; only deletions, quitting an app, and
  dangerous commands (sudo, rm -rf, force-push, disk erase…) still ask (ADR-0032).
- A guessed answer to a question that needs a tool (weather, time, "open …") is
  no longer shown or spoken before the tool runs; voice-mode examples that a
  weak model copied into its reply ("Chrome khol diya") are gone.
- Replies stay in Roman Hinglish when you speak Hinglish, never Devanagari;
  the voice converts common Hindi words itself so it still pronounces them
  right.
- Greetings and small talk ("hi", "acha ji", "Hi, bhaiya") get one friendly
  line and never run a tool.
- A twin that says it opened something ("Chrome kholega") without doing it is
  sent back to actually open it, or to say honestly that it could not.
- Tool arguments in the wrong type ("false", "30") are fixed instead of failing.

### Assistants
- Vyom and Vyomara are the only assistants you talk to. Behind them works an
  inner team (Khoj for research, Yatra for travel, Kavach for Mac health,
  Lipi for writing): the twins hand tasks over with the new `delegate` tool
  and pass the report back, and you see each step ("Yatra: Getting the
  weather…") (ADR-0029). A per-twin character is stored for the prompt.
- Helper agents (`explore`, `delegate`) no longer stop after 30 seconds.
- `screen_time`: per-app time recorded locally while the app runs, and a
  gentle break reminder after three hours of continuous use.

## [2.0.0] — 2026-11-15

Vyom now works like a full coding agent on your Mac: it keeps its prompt
cached so every turn starts fast, searches the web without any setup, and
reaches GitHub, VS Code, Chrome, and the Mac itself through approved tools.

### Faster
- The system prompt and tool list stay identical for a whole conversation;
  per-turn facts (date, project, git state, memories, project instructions)
  travel with your message. On a 14B model a turn after an edit starts in
  about a second instead of ~40 s (ADR-0026).

### Coding agent
- Git tools (`git_info`, `git_commit`, `git_branch`, `git_sync`),
  `multi_edit`, `check_problems`, background commands, notebook editing.
- Slash commands (`/review`, `/fix`, `/test`, `/commit`, `/explain`, and the
  project's own), afterEdit hooks, project instructions from `AGENTS.md`,
  `CLAUDE.md`, and similar files.
- Plan mode, pictures for vision models, an `explore` helper for broad code
  searches, and summaries of early turns in long conversations.
- `vscode`: open a file at a line, compare two files, add a folder, install
  or list extensions.

### GitHub
- `github`: repositories (view, create, clone), pull requests (list, view,
  checks, diff, create, comment, review, merge, close, checkout), issues
  (list, view, create, comment, close), workflow runs (list, failed-step
  logs, rerun), releases (list, create). Every write is shown as the exact
  `gh` command.

### Web and browser
- Web search without configuration (DuckDuckGo; SearXNG when configured;
  Wikipedia and Google News as a fallback), `fetch_url`, `news_headlines`,
  weather, exchange rates, latest software versions.
- `browser` drives your own Chrome: search, open, read, click, type into a
  site's search box or form, find text, scroll, back, tabs. Also in the CLI.

### Mac
- `mac_control`: volume, mute, dark mode, lock screen, sleep, screenshot,
  clipboard, notifications, typing and key presses in the front app, System
  Settings panes, Wi-Fi, running apps. Each action is shown and approved.
- `control_application` finds Finder and other system apps, and apps
  anywhere on disk through Spotlight.

### Platform
- MCP servers from `mcp.json`, command permissions kept across restarts
  (with safe `*` patterns), memories across conversations, everyday tools
  (time, calculator, units, dates, Mac status).

## [1.0.0] — 2026-11-07

The first release of Vyomara: a local-first AI agent for macOS with two
assistants, **Vyom** and **Vyomara**.

### Assistants and voice
- Two assistants with their own voices: Vyom (Aman, male) and Vyomara (Lekha,
  female). Switch between them from the sidebar.
- English, Hindi, and Hinglish, typed or spoken.
- On-device speech recognition (whisper.cpp), with a Hindi + English model
  and a fast English model.
- Voice conversations without a wake phrase. You can interrupt, and spoken
  approvals ("haan / nahi") work.

### Coding agent
- Finds projects by name, searches and reads code, edits files, and runs
  tests and commands.
- A live plan and a live step list for multi-step tasks.
- Proposed edits shown as diffs in Vyomara and side by side in VS Code.
- Undo for any request's approved file changes.
- Follows project instructions from `AGENTS.md`, `CLAUDE.md`,
  `.github/copilot-instructions.md`, and `.cursorrules`.
- Memories across conversations.
- Every reply ends with a list of verified actions.

### Apps and web
- Opens and controls Mac apps (focus, hide, maximize, full screen, quit).
- Web search, news headlines, and page reading answered in the chat. Links
  that do not come from a real source are removed.
- Chrome is used only when you ask for the browser.

### Desktop app
- Home screen with the animated orb, plus History (search, resume, delete),
  Models, Permissions, and Memories panels.
- **Mini Vyom:** a small always-on-top window for working in other apps. It
  is off by default; turn it on from the sidebar.
- A Models panel to download, switch, configure, and remove Ollama and
  Hugging Face models.
- The first reply arrives in about a second: the model reads the assistant's
  instructions in the background while it loads.
- Animations pause in windows you are not looking at, so they do not take GPU
  time from the model.
- An app icon that matches the logo on macOS 26.

### Safety
- Every edit, deletion, command, app launch, and web request needs your
  approval. Permissions you remember can be revoked.
- Protected system and credential locations are blocked, and symlinks are
  never followed.
- Text in files and web pages is treated as data, not instructions.

[1.0.0]: https://github.com/krnitish-shiv/Vyomara/releases/tag/v1.0.0
