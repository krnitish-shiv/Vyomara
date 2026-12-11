<div align="center">

<img src="docs/assets/banner.png" alt="Vyomara — AI Twins. One Orbit. Your Control." width="100%">

<br>

**Two AI assistants for your Mac, Vyom and Vyomara: they code, run your apps and day, browse the web, and talk with you in English, Hindi, or Hinglish.
Everything runs on your Mac, every action is shown, and anything risky asks first.**

<br>

![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon-111827?style=for-the-badge&logo=apple&logoColor=white)
![Local first](https://img.shields.io/badge/100%25-on--device-4d5cff?style=for-the-badge)
![Ollama](https://img.shields.io/badge/models-Ollama-0b1020?style=for-the-badge&logo=ollama&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-45-27d9ff?style=for-the-badge&logo=electron&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=for-the-badge&logo=typescript&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-22c55e?style=for-the-badge)

[Features](#-what-it-can-do) · [The Saltanat](#-the-saltanat-two-twins-ten-desks) · [Mini Vyom](#-mini-vyom) · [Quick start](#-quick-start) · [Models](#-models) · [Voice](#-voice) · [Safety](#-safety-first) · [Docs](#-documentation)

</div>

---

## ✨ Meet Vyom and Vyomara

Vyomara is a **local-first AI agent for macOS** with two assistants, the *AI Twins*:

| | Assistant | Who they are | Voice |
|---|---|---|---|
| 🔵 | **Vyom** | the builder: calm, logical, dry humour | Ritvik (Maya 2), Mac voice as fallback |
| 🟣 | **Vyomara** | the explorer: warm, curious, a planner | Ahana or another Maya 2 voice you pick, Mac voice as fallback |

Call one by name ("Vyomara, …") and only that twin answers. Both can do
everything; they differ in how they talk, what they remember, and how they feel.

Describe what you want in plain words. The assistant finds the right project
on your Mac, reads and changes code, runs tests, opens apps and websites, and
searches the web. Every model runs on your machine through
[Ollama](https://ollama.com): **no cloud model, no account, no data leaving
your Mac** by default. The one exception is opt-in: the **Cloud helper**
switch in Permissions (off by default) lets the twins hand hard, non-private
tasks to Badal on a free cloud model; memory, secrets and files never leave.

<p align="center">
  <img src="docs/assets/screenshots/home-models.png" alt="Vyomara home screen with the Models panel open" width="100%">
  <br><sub>The home screen, with the <b>Models</b> panel open on the right.</sub>
</p>

## 🚀 What it can do

| You say… | Vyom does… |
|---|---|
| *"vyomara project mein num_ctx kaha set hota hai?"* | Finds the project by name, searches the code, and answers with the file and line. |
| *"shop project ka failing test fix karo"* | Runs the tests, reads the failure, proposes a fix as a diff, and runs the tests again. |
| *"src/agent ka structure samjhao"* | Maps the folder, reads the key files, and explains them. |
| *"keylessrn project VS Code mein kholo"* | Finds even nested projects (`~/Projects/openSpace/KeylessRN`) and opens them. |
| *"cart.js mein applyDiscount VS Code mein kholo"* | Finds the definition and opens VS Code at that line. |
| *"aaj ki top news kya hai?"* | Reads current headlines and answers in the chat, with real links. |
| *"react.dev/blog padh ke batao latest post kya hai"* | Reads the page itself and answers with a link. |
| *"VS Code full screen karo"* | Focuses, hides, minimizes, maximizes, or quits apps. Quitting always asks. |
| *"react native ka latest version kya hai?"* | Asks the npm registry directly and answers with the version and release date. |
| *"Patna ka mausam kaisa hai?"* / *"100 dollar kitne rupaye?"* | Live weather and forecast; today's exchange rate. |
| *"abhi London mein kitne baje hain?"* / *"18% of 2499?"* | Exact time anywhere, exact maths, unit and date conversions, and this Mac's battery and disk. |
| *"undo karo"* | Puts back the last request's approved file changes. |
| *"yaad rakhna: mera main project KeylessRN hai"* | Remembers it for future conversations (see **Memories**). |
| *"Goa ka 3 din ka trip plan karo, budget 20k, trains se"* | Hands it to Yatra, the travel desk, and tells you the plan in its own words. |
| *"Mac itna slow kyun hai?"* | Kavach checks disk, memory, battery and running apps, and reports. |
| *"Priya ka birthday kab hai? WhatsApp pe wish draft kar do"* | Looks her up in Contacts and opens a WhatsApp draft. **You** press send; it never sends. |
| *"meeting notes Notes app mein save kar do"* / *"Arijit ke gaane chalao"* | Saves a new note (after you approve) / plays from your Music library. |
| *"office se ghar ka raasta dikhao"* / *"living room ki lights band karo"* | Opens Apple Maps / runs your Shortcut for it (every Shortcut run asks first). |
| *"office mode sikh lo: VS Code kholo, Slack kholo, focus music chalao"* | Shows you the whole skill; once you approve, *"office mode"* runs those steps later (each step still asks as usual). Manage skills in Memory → **Skills**. |

<p align="center">
  <img src="docs/assets/screenshots/coding-answer.png" alt="Vyom answering a question about the code" width="49%">
  <img src="docs/assets/screenshots/approval.png" alt="Vyom asking for approval before running pnpm test" width="49%">
  <br><sub>Left: an answer found by reading the real code. Right: nothing runs until you approve it.</sub>
</p>

**Built for coding work**

- 🧭 **A plan you can watch:** a live checklist for multi-step tasks, plus every step it takes ("Reading …", "Running `pnpm test`").
- 🧾 **Diffs in VS Code:** proposed edits open side by side in VS Code. One click approves all edits in a task.
- ↶ **Undo:** undo any request's approved file changes.
- 📘 **Project rules:** follows your project's `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`, or `.cursorrules`.
- 🧰 **Developer tools:** read-only git, approved commits, one-diff multi-file edits, a Problems list from your typecheck/lint, background dev servers, and a read-only `explore` helper.
- 🗺️ **Plan first:** see the plan before anything changes, then press **Go ahead**.
- 🖼️ **Pictures:** paste a screenshot of an error for a vision model to read.
- 🔌 **MCP servers:** add GitHub, databases, and other tools via `mcp.json` (every call is approved).
- ✅ **Verified actions:** every reply ends with a list built only from real tool results, so the assistant never claims work it did not do.
- 🗂️ **History:** search past conversations, resume one, or delete it.
- 🧵 **Request line:** send the next request while one runs; up to 5 wait their turn, shown in **Activity** under **Waiting** with a ✕ to take one out.

## 👑 The Saltanat: two twins, ten desks

You are the Samrat; you only ever talk to Vyom and Vyomara. Behind them the
*Saltanat* does the work:

- **Ten desks**, each a fixed brief with six skills that open when needed:
  Vishwa (engineering), Khoj (research), Sandesh (writing, mail and chat
  drafts), Samay (calendar, reminders, plans), Kosh (money), Griha (home and
  health), Yatra (travel), Guru (learning and career), Kala (creative and
  media), Kavach (Mac health, devices, security). A twin hands over a task, the
  desk reports back, and the twin tells you in its own voice. A desk may ask
  other desks for help (one hop, never a chain); Vishwa's code is checked by a
  verifier.
- **Activity** (the task ledger): every request with its steps, budget, help
  requests and checks; a stopped task resumes where it stopped, and up to five
  requests wait in line while one runs.
- **Two people, not one prompt:** identity cards you can edit (**Twins**),
  a mood with a cause that fades, a daily routine, a nightly diary, and an
  evolving self with a changelog. They never pressure you and always say they
  are AI when sincerely asked.
- **Memory with privacy in code:** shared facts about you, what
  each twin knows about the other, and a private vault per twin. "Vyom ko mat
  batana" stays with Vyomara, checked before anything is shown or spoken. You
  can pin, edit, forget, or go incognito.
- **Settings page:** engines and work mode (Voice + work, or Deep work with a
  bigger coding model), memory in use, fuse status per engine, voices,
  permissions, privacy, Mini window, and the daily cap for messages the twins
  start themselves.

The design is in [the Saltanat picture](docs/empire-design.html) and
[the build spec](docs/empire-spec.md).

## 🪐 Mini Vyom

<p align="center">
  <img src="docs/assets/screenshots/mini-vyom.png" alt="Mini Vyom floating over a code editor" width="100%">
</p>

A small, always-on-top assistant for when you are working in VS Code, Chrome,
or any other app. Turn it on with the **Mini Vyom** switch at the bottom of the sidebar (also
in Settings; it is off by default). It shows:

- whether it is listening, and what it heard;
- what it is doing right now;
- approval questions, answered with **Haan / Nahi**.

Press **⌥Space** anywhere to talk, type or dictate in its box, drag it
anywhere, or click **↗** to open the full window. It only animates while it
listens or speaks, so it never takes GPU time from your model.

## ⚡ Quick start

**Requirements**

- A Mac with Apple Silicon (24 GB RAM recommended for 14B models)
- Node.js `>= 22.22.1` and pnpm `12.16.1`
- [Ollama](https://ollama.com), running locally

```sh
# 1. Get the worker and the fast talker (about 9 GB + 2.5 GB)
ollama pull qwen3:14b
ollama pull qwen3:4b-instruct-2507-q4_K_M

# 2. Build Vyomara and install it in /Applications
pnpm install
pnpm install:mac
```

Optional: `pnpm setup:modelfiles` pins each model's context so Ollama never
reloads mid-conversation, and creates `vyom-deep` for Deep work (see
[Models](#-models)); `ollama pull qwen3-embedding:0.6b` lets the twins search
memory by meaning (`VYOM_EMBEDDINGS=on`).

After that, open **Vyomara** from Launchpad, Spotlight, or the Dock like any
other app. `pnpm package:mac` builds the app and a `.dmg` in `release/`
without installing them, and `pnpm desktop` runs the app straight from the
source while you develop. See [Building and installing](docs/building.md).

The first reply comes back in about a second. While the model loads, Vyomara
has it read the assistant's instructions in the background.

## 🧠 Models

Choose and manage models from the **Models** panel, with no code or config changes:

- download any model from the Ollama library, or GGUF models from Hugging Face (`hf.co/…`);
- see what each model supports: **Tools**, **Thinking**, **Vision**, or **Chat only**;
- switch models with one click (the previous model is unloaded to free memory);
- set the context window and turn "think first" on or off;
- remove models you no longer need;
- start Ollama if it is not running.

The default worker is `qwen3:14b`, with `qwen3:4b-instruct-2507-q4_K_M` as the
fast talker for greetings and small talk. **Deep work** (Settings) switches to
a bigger coding model for large jobs: `vyom-deep`, made by
`pnpm setup:modelfiles` from Gemma 4 26B by default, or from Qwen3-Coder-30B
with `--deep-base <tag or .gguf file>`. A mode switch is one visible model
load, never one per request. Read more in [the Ollama guide](docs/ollama.md).

## 🎙️ Voice

Speak Hindi, English, or a mix of the two. Speech recognition runs **on your Mac**.

1. Install the speech runtime once: `brew install whisper.cpp`.
2. In **Models → Voice recognition**, choose **Best · Hindi + English** (574 MB) or **Fast · English** (148 MB), or run `pnpm setup:hinglish` for the Hinglish model (Roman letters, about five times faster).
3. For natural voices, run `pnpm setup:maya` (Maya 2 on Apple Silicon; pick each twin's voice in Settings). `pnpm setup:voice` installs the smaller Kokoro voice. Without either, the Mac's own voices speak.
4. Press the orb, or **⌥Space**, and talk.

<details>
<summary><b>How a voice conversation works</b></summary>

- **Tap to record:** tap the mic, speak, then tap ■. The words appear in the
  message box so you can edit them before sending.
- **Conversation:** press the orb and just talk. No wake phrase is needed.
  The assistant waits for about 1.5 seconds of quiet, answers on screen and
  aloud, then listens again.
- Press the orb while it is talking to interrupt it.
- While it works, only "ruko / stop" (or a request that starts with "Vyom …")
  is taken, so room noise does not become a request.
- Approvals can be spoken: answer "haan / kar do" or "nahi / rehne do".
  Deleting needs "haan, delete karo".
- Say "bas" or "band karo" to end. A conversation also ends after two quiet
  minutes.
- The Mac voices (Aman and Lekha) are the fallback; install their Enhanced or
  Premium versions in System Settings → Accessibility → Spoken Content →
  Manage Voices.

See [ADR-0018](docs/adr/0018-voice-wake-phrase-spoken-approvals.md).
</details>

## 🛡️ Safety first

Nothing happens behind your back. **Full control** (Permissions, on by
default) lets the twins search, open, run everyday commands and edit files
without a card; every step still shows in the chat and in Activity, and the
rows below marked *always* ask even with full control on. Turn full control off
and every action asks (ADR-0032).

| Action | What you see first |
|---|---|
| File edit | A diff, in Vyomara and in VS Code. **Approve all edits in this task** applies the rest without asking again. |
| Delete (*always*) | You type `DELETE`, and the item goes to the Trash. |
| Shell command | The exact command and the folder it runs in. |
| App, website, or web read | What opens, and which site receives the request. **Always allow** remembers trusted ones (revoke them in **Permissions**). |
| Chrome | Used only when you ask for the browser. Normal web questions are answered in the chat. |
| Teaching a skill (*always*) | The whole skill (name, when, every step). A skill never grants a permission. |
| Running a Shortcut (*always*) | The Shortcut's exact name; it can control devices (ADR-0039). |
| Mail, WhatsApp, Slack | A draft opens in the app for **you** to send. Nothing is ever sent by the twins. |
| Dangerous commands (*always*) | `sudo`, `rm -rf`, force-push, disk erase, quitting an app. |

- **Protected places:** `/System`, `/usr`, `~/.ssh`, keychains, and cloud credentials are blocked. Symlinks are never followed.
- **Safe edits:** edits are atomic, and they fail if the file changed after you reviewed it.
- **No made-up links:** links that did not come from a real source are removed from replies.
- **Untrusted content:** text in files and web pages is treated as data, never as instructions.
- **Secrets:** passwords, OTPs, card, Aadhaar and PAN numbers are never remembered or indexed.
- **Safety and wellbeing:** self-harm talk gets a fixed reply with Indian helplines; long screen time or late nights get at most one gentle hint a day.
- **Your data:** conversations, memories and the ledger stay in local databases until you delete them. Use FileVault for encryption at rest.

Commands run with your user permissions and are not sandboxed, so read each one before you approve it.

## 💻 Command line

The CLI uses the same agent, tools, and approvals. It shows diffs and asks `y/N`:

```sh
pnpm dev                                    # interactive chat
pnpm dev -- "find where the cart total is computed in my shop project"
pnpm dev -- --model qwen3:14b "explain src/agent/agent.ts"
pnpm dev -- --session <session-id> "continue"
pnpm dev -- --sessions list | show <id> | delete <id> --confirm
```

<details>
<summary><b>Configuration</b></summary>

Settings are read from environment variables at startup; `.env` files are not
loaded. [`.env.example`](.env.example) lists every setting.

| Variable | Default | Purpose |
|---|---|---|
| `VYOM_OLLAMA_MODEL` | `qwen3:14b` | Model (the Models panel overrides it) |
| `VYOM_OLLAMA_NUM_CTX` | `32768` | Context window requested from Ollama |
| `VYOM_OLLAMA_THINK` | `false` | Let thinking models reason first (slower) |
| `VYOM_MAX_AGENT_ITERATIONS` | `40` | Model steps per request |
| `VYOM_MAX_TOOL_CALLS` | `80` | Tool calls per request |
| `VYOM_COMMAND_TIMEOUT_MS` | `120000` | Maximum command run time |
| `VYOM_ALLOWED_ROOTS` | whole Mac | JSON array to restrict file access |
| `VYOM_SEARXNG_URL` | unset | Your SearXNG instance for web search; without it, DuckDuckGo is used (Wikipedia and Google News if it is unavailable) |
| `VYOM_CLOUD_HELPER` | off | CLI: `coarena` turns on the opt-in cloud helper Badal ([ADR-0035](./docs/adr/0035-opt-in-cloud-helper.md)); also needs `COARENA_API_KEY`. The desktop ignores it and uses the **Cloud helper** switch in Permissions (off by default, saved in `cloud.json`; still needs `COARENA_API_KEY`, and shows today's free allowance when on). The twins may hand hard, non-private tasks to it; Coarena keeps every prompt, so private tasks are refused in code. `VYOM_CLOUD_MODEL` picks the first model (default `ergo-1-0`). |
| `VYOM_MEMORY_AUTOWRITE` | `off` | `on` lets the twins remember facts from each turn by themselves, after the reply (spec §4.4): the local worker extracts them, passwords/OTPs are never stored, "X ko mat batana" stays private, changed facts replace old ones with history kept. `judge` also asks the model to reconcile. Off by default because the extra model call can slow the next turn. Incognito never writes. |
| `VYOM_KNOWLEDGE_FOLDERS` | off | JSON array of up to 8 folders, e.g. `'["~/Documents/Notes"]'`: their notes, PDFs and Word files are indexed on this Mac while it is idle, and the twins (and the Khoj and Guru desks) can search them with `search_my_files`. Never the whole disk or home folder; hidden and dependency folders, symlinks and secret-looking lines are skipped. `pnpm dev -- --index-files` builds the index now. With `VYOM_EMBEDDINGS=on` it also searches by meaning. See [tools](./docs/tools.md#your-files-knowledge-index-off-by-default). |
| `VYOM_TALKER_MODEL` | `qwen3:4b-instruct-2507-q4_K_M` | Fast talker for small talk; `off` sends everything to the worker |
| `VYOM_MODE` / `VYOM_DEEP_MODEL` | `normal` / `vyom-deep` | CLI work mode and the Deep-work model (the desktop uses its own switch) |
| `VYOM_EMBEDDINGS` | `off` | `on` searches memory (and indexed files) by meaning too; needs `qwen3-embedding:0.6b` |
| `VYOM_NIGHTLY_MODEL` | `off` | `on` lets the nightly reflection, diary and weekly summaries use the model |
| `VYOM_IMAGE_ENGINE` | unset | `mflux` turns on `make_image` (one picture at a time) |
| `VYOM_PROVIDER` | `ollama` | `placeholder` runs without a model |
| `VYOM_DEBUG` | unset | `1` prints diagnostic events |

The Ollama URL must be loopback (`localhost`, `127.0.0.1`, or `::1`).
</details>

## 🧩 How it works

```
┌──────────────── Electron app ────────────────┐
│  React UI · Mini Vyom · voice in and out     │
└──────────────────────┬───────────────────────┘
                       │ secure IPC
┌──────────────────────▼───────────────────────┐
│  Door ── the twin you called (Vyom/Vyomara)  │
│  Twin: identity · mood · memory · talker     │
│        │ delegate                            │
│  Ten desks (skills) ── ledger · budgets      │
│        │                                     │
│  Tools: files · code · commands · apps ·     │
│  web · Mail · Calendar · Notes · Maps · …    │
│  Governance: safety · privacy · resources    │
└────────┬─────────────────────────────────────┘
         │ localhost only
   ┌─────▼─────┐        ┌───────────────────────┐
   │  Ollama   │        │ SQLite: history,      │
   │ (your GPU)│        │ memory, ledger, traces│
   └───────────┘        └───────────────────────┘
```

Read [the architecture](docs/architecture.md), [where the code lives](docs/code-organisation.md),
[the agent tools](docs/tools.md), and [ADR-0033](docs/adr/0033-empire-architecture.md).

## 🛠️ Development

```sh
pnpm check             # typecheck + all unit tests
pnpm test:desktop-ui   # Electron UI smoke test
pnpm eval              # coding evaluation against a real model (needs Ollama)
pnpm eval:talk         # spoken Hinglish requests; also eval:routing, eval:privacy,
                       # eval:honesty, eval:tell-apart, eval:memory, eval:desks, eval:no-pressure
pnpm build             # compile main, preload, and renderer into out/
pnpm package:mac       # standalone Vyomara.app + .dmg in release/
pnpm install:mac       # the same, then install in /Applications
```

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Use
pnpm only, and never commit secrets.

## 📚 Documentation

| | |
|---|---|
| [Changelog](CHANGELOG.md) | What changed in each release |
| [The Saltanat picture](docs/empire-design.html) | Twins, desks, memory and engines in one map, with what is built |
| [Saltanat build spec](docs/empire-spec.md) | The target architecture, phases and acceptance criteria |
| [Where the code lives](docs/code-organisation.md) | The module map and the order of work |
| [Product direction](docs/product-direction.md) | Where Vyomara is going: coding agent → apps & web → voice |
| [Architecture](docs/architecture.md) | Modules and how they fit together |
| [Agent tools](docs/tools.md) | Every tool, its limits, and its approvals |
| [Ollama guide](docs/ollama.md) | Models, context, thinking, and running any local model |
| [Building and installing](docs/building.md) | Every command, the app bundle, the .dmg, and releases |
| [Decisions (ADRs)](docs/adr/README.md) | Why things are built the way they are |

## 📄 License

Vyomara is free and open source under the [MIT License](LICENSE).

<div align="center">
<br>
<img src="docs/assets/logo.svg" width="64" alt="Vyomara logo">
<br>
<sub><b>Vyomara</b> · AI Twins. One Orbit. Your Control.<br>Made with ❤️ in India, running on your Mac.</sub>
</div>
