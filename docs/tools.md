# Agent tools

Vyom works through a fixed set of tools. The model chooses which to call; the
tool registry validates every argument, the policy gateway decides whether the
effect is allowed, and approval ports ask the user before anything changes.
Tool results go back to the model as data, never as instructions.

All paths are absolute. Protected locations are always refused, including:
- `/System`, `/Library`, `/Applications`, `/usr`, `/bin`, `/etc`, and `/var`
- `~/.ssh`, `~/.gnupg`, `~/.aws`, `~/.kube`, `~/.docker`, and
  `~/.config/gcloud`
- keychains, `.netrc`, `.npmrc`, and Vyomara's own data folder

Symlinks are never followed. `VYOM_ALLOWED_ROOTS` (JSON array) narrows access;
`[]` disables filesystem tools. The default is the whole Mac.

## Read-only (no approval)

| Tool | Arguments | Notes |
|---|---|---|
| `list_directory` | `path`, `maxEntries?` | Direct children only. |
| `directory_tree` | `path`, `maxDepth?`, `maxEntries?` | Recursive structure. `node_modules`, `.git`, `dist`, `build`, `.venv`, … are listed with `collapsed: true` and not expanded. |
| `find_files` | `query`, `path?`, `maxEntries?` | Name fragment (`vyomara`) or glob (`*.test.ts`). Without `path` it searches the whole Mac, home and project folders first. Dependency folders are skipped. |
| `search_text` | `pattern`, `path`, `glob?`, `ignore_case?`, `max_results?` | Content search like grep. Regex, or literal text when the regex is invalid. Skips binary files, files over 1 MiB, and dependency folders. Returns `path`, `line`, `text`. |
| `update_plan` | `plan` | The agent's checklist for multi-step tasks, one step per line: `- [x]` done, `- [>]` in progress, `- [ ]` to do. It has no side effects. The desktop shows it as a live checklist and the CLI prints it. |
| `read_file` | `path`, `offset?`, `limit?` | UTF-8 text, up to ~800 lines per call (max 2,000), within the output budget. Returns `startLine`, `endLine`, `totalLines`, `truncated`; continue with `offset = endLine + 1`. Files above `VYOM_MAX_FILE_BYTES` (2 MiB) are refused. |

## Your files (knowledge index, off by default)

| Tool | Arguments | Notes |
|---|---|---|
| `search_my_files` | `query`, `max_results?` (1–8, default 5) | Passages from the owner's notes and documents, with file path and part number, by words (FTS5) and, with `VYOM_EMBEDDINGS=on`, by meaning (RRF). Each passage is at most 1,200 characters; the result says `untrusted: true` (file text is data, not instructions). Listed by the Khoj and Guru desks. |

The tool exists only when `VYOM_KNOWLEDGE_FOLDERS` names folders, a JSON array
of up to 8 absolute paths (`~/` allowed), e.g. `'["~/Documents/Notes"]'`.
Without it the tool list (and the cached prompt) is unchanged, and it is one
tool slot when on. ([ADR-0041](./adr/0041-file-knowledge-index.md))

- **What is read:** `.md`, `.txt`, `.csv`, `.json`, `.html`, source files and
  similar text (up to 1 MiB), PDFs (Apple PDFKit) and `.docx`/`.doc`/`.rtf`/`.odt`
  (`textutil`) up to 32 MiB, on this Mac with no network. Hidden entries,
  `node_modules`, `.git`, build folders and Mac packages are skipped; symlinks
  are never followed; binary files are skipped. Lines that look like a
  password, key, OTP or card number are dropped before storing.
- **Where:** each folder must be inside the allowed roots, not protected, not a
  symlink, and narrower than `/`, `/Users`, `/Volumes` or the home folder.
- **When:** the `file-index` job runs every 20 minutes while the Mac is idle
  (never during a request or a spoken reply): at most 60 changed files per
  run, 60 chunks (~1,000 characters each, overlapping) per file, 2,000 files
  and 20,000 chunks in all. Changed files (size or modified time) are read
  again; deleted files and folders taken off the list are dropped. Chunks live
  in `<data>/knowledge.db`. `pnpm dev -- --index-files` builds it now;
  `pnpm dev -- --search-files "words"` searches it.

## Everyday helpers

Local tools with no side effects and no approval, always available:

| Tool | Arguments | Notes |
|---|---|---|
| `current_time` | `timezone?` | Date, time, weekday, and UTC offset on this Mac; with `timezone` (a city such as `London` or an IANA zone such as `America/New_York`) also the time there. |
| `calculate` | `expression` | Exact arithmetic without `eval`: `+ - * / ^`, `mod`, parentheses, `%` and "15% of 2400", `!`, `sqrt`, `log`, `ln`, trig in degrees, `min`, `max`, `pi`, `e`. |
| `convert_units` | `value`, `from`, `to` | Length, mass (including quintal), volume, area (sq ft, acre, hectare), speed, data size, time, and temperature. |
| `date_math` | `date?`, `other_date?` or `add?` | Days between two dates, or a date plus `+45 days`, `-2 weeks`, `3 months`. |
| `system_info` | — | macOS version, model, chip, memory, free disk, battery and charging state, uptime. |

With web access, these ask once per host like other web requests (**Always allow** remembers the host):

| Tool | Arguments | Source |
|---|---|---|
| `weather` | `place`, `days?` | Open-Meteo: current conditions and up to 7 days (temperature, feels-like, humidity, rain chance, wind, sunrise, sunset). |
| `currency_convert` | `amount`, `from`, `to` | European Central Bank reference rates via frankfurter.dev (major currencies; not AED or crypto). |
| `software_version` | `name`, `ecosystem?` | The latest release from the official registry: npm (default), PyPI, Homebrew, or GitHub releases (`owner/repo`). |

The agent is told to use these instead of its memory. When a question asks for
current information ("latest", "today", prices, versions, weather) and the
model answers without any tool, or asks "should I fetch it?" instead of
reading, the app sends it back to look it up (at most twice per request).

## File changes (reviewed)

Each call waits for the user. The desktop shows a diff (the CLI prints one) and
nothing is written until approval.

| Tool | Arguments | Notes |
|---|---|---|
| `edit_file` | `path`, `old_text`, `new_text`, `replace_all?` | `old_text` must match exactly once (or every occurrence with `replace_all`). The error says when it is missing or ambiguous, so the model can retry. |
| `write_file` | `path`, `content` | Creates a new file or replaces an existing one. |
| `create_directory` | `path` | Parent must exist. |
| `delete_path` | `path` | User must type `DELETE`. Moves to Trash. `/`, `/Users`, and `/Volumes` are refused. |

All file changes follow these rules:
- **Atomic:** writes go to a temporary file in the same folder, then an atomic
  rename.
- **Stale-file check:** a change is refused if the file changed after review
  (device, inode, size, modification time, and SHA-256 are compared).
- **Permissions:** new files and folders are owner-only.

Results are `{status: "applied" | "rejected", operation, path}`.

## Actions (approved)

These tools exist only when the host provides an approval port (`fetch_url`
and `web_search` also need a web client). The desktop and CLI both do. They are also gated by the policy effects `shell`, `launch`,
and `network`.

| Tool | Arguments | Notes |
|---|---|---|
| `run_command` | `command`, `cwd`, `timeout_seconds?` | Runs `zsh -l -c` in `cwd`, with `CI=1`, no color, no pager, no stdin, and an augmented `PATH`. The whole process group is stopped on timeout or Stop. Output keeps the first ~6 KB and last ~14 KB. Returns `exitCode`, `timedOut`, and `output`. |
| `open_application` | `application`, `path?`, `line?` | Any installed app, by name or alias (`vscode`, `chrome`, …). Optionally opens a file or folder in it. With `line`, VS Code jumps to that line (`code -g`). |
| `control_application` | `application`, `action` | Window-level control of a running app. `focus` brings it to the front, `hide` hides it, `minimize` sends all its windows to the Dock, `restore` brings minimized windows back, `maximize` fills the main screen (without the menu bar and Dock) with its front window, `fullscreen` toggles macOS full screen, and `quit` closes it. Window actions wait a few seconds for an app that is still starting. The app is found by its bundle on disk (the application folders, `/System/Library/CoreServices` for Finder, then Spotlight by display name), so an unknown name never opens a macOS dialog. See the permissions list below the table. |
| `open_url` | `url`, `browser?` | Only `http`/`https`, without credentials. The approval card says the website receives the URL. Vyom cannot read the page. |

| `fetch_url` | `url`, `offset?` | Vyomara downloads a public page and returns its `title` and text `content`, paged with `nextOffset`. The first page of results also includes up to 25 `links`. See the limits below the table. |
| `web_search` | `query` | DuckDuckGo's HTML results by default (no key); a SearXNG instance when `VYOM_SEARXNG_URL` is set. Returns up to 10 `{title, url, snippet}`. Falls back to Wikipedia + Google News (own approval) when the engine is unavailable. |

`control_application` needs these macOS permissions for Vyomara:
- **Automation:** for `hide` and `quit`. macOS asks the first time.
- **Accessibility:** for `minimize`, `restore`, `maximize`, and
  `fullscreen`, set in System Settings → Privacy & Security. The error
  message explains this.

A standing app grant covers every action except `quit`, which always asks.

`fetch_url` limits:
- Only `http`/`https`, text content types, 3 MB, a 20 s timeout, and at most 5
  redirects.
- Requests are sent as `Vyomara/0.1` with no cookies or credentials.
- Loopback, private, link-local, and `.local` hosts are refused, including
  through redirects.

A rejected action returns `status: "rejected"` with a note telling the model
not to retry it unchanged.

**Standing permissions ([ADR-0017](./adr/0017-standing-permissions.md)).**
"Always allow" on an approval card, or **Allow** in the desktop Permissions
panel, saves a grant that skips future prompts until it is revoked:

- `open_application` for that app;
- `open_url` for that browser;
- `fetch_url` and `web_search` for that host.

Grants are stored in `permissions.json` in the app's data folder.

**Remembered approvals.** For commands, "Always allow here" (CLI: answer `a`)
remembers that exact command in that exact folder until the app quits. Edits,
new files, and deletions always ask. Everything done without a prompt is still
listed in Verified actions, marked "(always-allowed)". See
[ADR-0016](./adr/0016-web-reading-and-remembered-approvals.md).

## Coding helpers

| Tool | Approval | Notes |
|---|---|---|
| `multi_edit` | Reviewed diff | Several `{old_text, new_text, replace_all?}` edits to one file, applied in order and reviewed as one diff. |
| `git_info` | None | Read-only git without a shell: `status`, `diff` (`staged`, `target` file/branch), `log`, `show`, `branches`. Targets cannot be options. |
| `git_commit` | Exact command | `git add -A` (or the listed files) and `git commit -m …`, shown before it runs. Never pushes. |
| `git_branch` | Changes: exact command | `list` (no approval), `create` (optionally `from`), `switch`, `delete` (merged only, `-d`), `stash`, `stash_pop`. |
| `git_sync` | Pull/push: exact command | `fetch` (no approval), `pull --ff-only`, `push` (sets upstream the first time). Never forced. |
| `github` | Writes: exact command, every time | Uses your `gh` login. Read: `repo_view`, `pr_list`, `pr_view`, `pr_checks`, `pr_diff`, `issue_list`, `issue_view`, `run_list`, `run_log` (failed steps), `release_list`. Write: `repo_create`, `repo_clone`, `pr_create`, `pr_comment`, `pr_review`, `pr_merge`, `pr_close`, `pr_checkout`, `issue_create`, `issue_comment`, `issue_close`, `run_rerun`, `release_create`. |
| `vscode` | Open/diff/add folder: the "Open Visual Studio Code" card (one "Always allow" covers it); `install_extension`: exact command | `open` (path, line), `diff` (two files side by side), `add_folder`, `install_extension`, `list_extensions` (no approval). Runs the `code` command from the app bundle. |
| `mac_control` | Every action, every time (no "always") | `volume`, `mute`, `unmute`, `dark_mode`, `lock_screen`, `sleep`, `screenshot` (to the Desktop), `clipboard_get` (its text goes to the local model), `clipboard_set`, `notify`, `type_text` and `press_key` (into the front app; need Accessibility), `open_settings` (a System Settings pane), `wifi` on/off, `running_apps` (no approval). Uses `osascript`, `pbcopy`/`pbpaste`, `networksetup`, `screencapture`; arguments are passed, never spliced into scripts. |
| `mac_apps` | `notes_create` and every playback change, every time (no "always") | The owner's Notes, Contacts, Music and Photos in one tool (one tool slot, not four). Read freely: `notes_search` (≤ 20, id/title/folder/modified/200-char snippet), `notes_read` (≤ 8,000 chars, `truncated`), `contacts_search` (≤ 10 people: phones, emails ≤ 5 each, birthday), `music_now_playing`, `photos_albums` (≤ 50, name + count), `photos_recent` (≤ 25 newest: name, file name, date, favourite, size; no location). Approved: `notes_create` (title, body, folder), `music_play` (library match by `song`/`artist`/`album`/`playlist`, or resume), `music_pause`, `music_next`, `music_previous`. Nothing edits or deletes a note, changes a contact, or exports or deletes a photo. Password-looking note lines are hidden; note and contact text goes only to the local model and is never logged. JXA with the request as one JSON argument, never spliced into scripts. Desks: Sandesh, Samay (notes, contacts), Kala (music, photos). |
| `check_problems` | Exact command | Runs the project's own typecheck/lint script, or `tsc`, `cargo check`, `go vet`, `ruff`, `swift build`, and returns problems as `file:line:column` with a message. |
| `run_command` with `background: true` | Exact command | Starts a server or watcher that keeps running after the request; returns an id and its first output. |
| `command_output` | None | `read` new output of a background command, `stop` it, or `list` them. All stop when Vyomara quits. |
| `explore` | None | A read-only helper agent answers a code question in its own context and reports back with `path:line` references. It sees the same tools but can run only the read-only ones. |
| `notebook_edit` | Reviewed diff | Replace, insert, or delete one cell of a Jupyter notebook; stale outputs of a replaced code cell are cleared. |

## Messages, Maps, and Shortcuts (the Doot connectors)

Desk tools for Sandesh, Yatra, and Kavach. They are registered for every
request (so the system prompt and tool list stay the same and Ollama's cached
prefix stays valid), but each sits on only one desk card. See
[ADR-0039](./adr/0039-chat-drafts-maps-and-shortcuts.md).

| Tool | Arguments | Approval | Notes |
|---|---|---|---|
| `draft_message` | `app` (`whatsapp` or `slack`), `text`, `to?`, `team?` | Every draft: the card shows the app, the recipient, and the full text (full control opens it at once; the owner still sends) | Opens the draft in the app; **never sends**. WhatsApp: `to` is a phone number with country code (`+91 98765 43210` → `919876543210`; a bare 10-digit number is refused), or left out so the owner picks the chat; `whatsapp://send?phone=…&text=…`, falling back to `https://wa.me/…` in the browser when the app is missing. Slack: links cannot carry text, so the text goes to the clipboard (`pbcopy`, through stdin) and `slack://channel?team=T…&id=C…` (or `slack://user`, or `slack://open`) opens; ids only, never `#names`. Text is 1–4,000 characters, URL-encoded with `encodeURIComponent` (spaces `%20`, new lines `%0A`). |
| `open_maps` | `action` (`directions`: `to`, `from?`, `mode?` driving/walking/transit; `search`: `query`) | The "Open Maps" card, like `open_application`; **Always allow Maps** (`app:Maps`) covers later calls | `maps://?saddr=…&daddr=…&dirflg=d\|w\|r` or `maps://?q=…`. Places are one line, at most 200 characters. Vyomara cannot see what Maps shows. |
| `shortcuts` | `action` (`list` with `filter?`; `run` with `name`) | `list`: none. `run`: every time, naming the shortcut; no "always", and **full control still asks** | `/usr/bin/shortcuts list` (at most 200 names, `truncated` when cut) and `shortcuts run -- <name>` as an argv array, never a shell. The name must match a listed shortcut (exactly, or one case-only match). A run stops after 60 s; output is cut to 2,000 characters with password- or code-looking lines hidden. This is how HomeKit devices are controlled: through shortcuts the owner made. |

All three use `/usr/bin/open`, `pbcopy`, or `shortcuts` with an argument
array (`connectors/mac/process.ts`): model text never reaches a shell or a
script.
## Taught skills ("ek baar sikhao, hamesha kare")

The owner can teach a twin a repeatable procedure once and ask for it by name
later ([ADR-0040](./adr/0040-taught-skills-and-farmaan-line.md)).

| Tool | Approval | Notes |
|---|---|---|
| `learn_skill` | The whole skill, every time (no "always"; full control still asks) | `name` ("office mode"), `when` (one line), `steps` (numbered, one per line), `desk` (a desk id, or leave out for the twin itself). Saved as `<data dir>/skills/<desk-or-twin>/<slug>/SKILL.md` in the same format as `data/desks/*/skills`. Exists only where an approval port exists. |
| `open_skill` | None | `name`, `desk?`. Returns a taught skill's steps (or a desk's built-in skill) with a note that they grant nothing. Every desk may use it. |

- **Bounds:** at most 50 taught skills, 20 steps, 300 characters a step,
  2,000 for the whole skill. A name cannot shadow a desk's built-in skill.
  Steps that read like orders to the assistant are refused.
- **Listing:** each turn, the twin's context names its own skills and the
  desks' skills (name and when-to-use only); a desk's first message names its
  own. The system prompt and tool list never change, so the cached prompt
  holds.
- **Not a permission:** every action a skill leads to still asks as usual and
  stays inside the desk's tool list.
- **Manage:** Yaad-khana → **Hunar** lists every taught skill with its steps
  and deletes one.

## The farmaan line (desktop)

While a farmaan runs, the message box stays open: what you send then **joins
the line** instead of being refused. At most **5** wait; the next is refused
with a message. They run one at a time, first in first out, in the
conversation that is open when their turn comes. Each waiting farmaan is a task
in state `submitted`; it becomes `working` when it starts. The Bahi-khata shows
them under **Line mein** with their place and a ✕ to take one out; that never
stops the running task (use **Stop task**). Pictures and "undo karo" do not
join the line. Closing the window cancels the line. The CLI stays one request
at a time.

## Slash commands and hooks

- **Commands:** start a message with `/review`, `/fix`, `/test`, `/commit`, or
  `/explain <what>`. Add your own as Markdown prompts in
  `<project>/.vyomara/commands/<name>.md` or `~/.vyomara/commands/<name>.md`;
  `$ARGUMENTS` is replaced by the rest of the line. Project and home commands
  override the built-ins.
- **Hooks:** `<project>/.vyomara/hooks.json` with `{"afterEdit": "pnpm exec eslint --fix ."}`
  runs that command after each applied edit, through the normal command
  approval (so a cloned repository cannot run code on its own; choose
  **Always allow here** once). If it fails, its output goes back to the model to fix.

## Long conversations, plan mode, and pictures

- **Summaries:** when a conversation no longer fits the context window, its
  oldest turns are summarised by the model and sent as a short note before
  the recent turns, instead of being dropped.
- **Plan first** (composer toggle): the agent investigates with read-only
  tools and replies with a numbered plan; edits, commands, and launches are
  refused until you press **Go ahead**.
- **Pictures:** attach, paste, or drop up to four images. They go with that
  message to a model marked **Vision** (for example `qwen2.5vl:7b` or
  `gemma3:12b`) and are not stored in history.

## MCP servers

Vyomara can use tools from [Model Context Protocol](https://modelcontextprotocol.io)
servers. Put them in `mcp.json` in the data folder
(`~/Library/Application Support/vyomara/mcp.json`, or `$VYOM_DATA_DIR/mcp.json`),
in the same format as Claude Desktop:

```json
{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": { "GITHUB_PERSONAL_ACCESS_TOKEN": "…" }
    },
    "time": { "command": "uvx", "args": ["mcp-server-time"], "enabled": false }
  }
}
```

- Servers start with the app (stdio transport). Their tools appear to the
  model as `mcp_<server>_<tool>`, within a total limit of 64 tools.
- **Every call asks first**, showing the server, tool, and arguments.
  **Always allow** lasts until Vyomara quits.
- A server that fails to start is skipped; the CLI prints each server's state.
- MCP servers are programs you run with your own permissions. Only add ones
  you trust, and keep tokens in `env`, never in the chat.

### Which connectors help which desk

Built in (no MCP needed): Calendar and Reminders (`planner`, desks Samay,
Griha, Kosh, Guru), Mac Mail inbox and drafts (`mail`, Sandesh; never sends),
Notes, Contacts, Music and Photos (`mac_apps`, Sandesh, Samay, Kala), WhatsApp
and Slack drafts (`draft_message`, Sandesh; never sends), Apple Maps
(`open_maps`, Yatra), HomeKit and other devices through the owner's Shortcuts
(`shortcuts`, Kavach), the text on screen (`mac_control` → `read_screen`), Mac
controls and screen time (Kavach), the web, weather and currency (Khoj, Yatra,
Kosh). With every built-in tool on, about 50 of the 64 tool slots are used (`learn_skill` and `open_skill` included), so
roughly 14 MCP tools fit (Mac app connectors share one tool, `mac_apps`, to keep it that way); prefer small servers and turn off (`"enabled": false`)
what you do not use.

| Desk | Useful MCP servers (check the current package name before adding) |
|---|---|
| Vishwa (Engineering) | GitHub's official server (issues, PRs) |
| Khoj (Research) | a fetch server (`uvx mcp-server-fetch`) for pages the built-in fetch cannot read |
| Sandesh (Communication) | a mail or Slack server you trust, only if you want reading; drafts are built in and every send is still approved |
| Kosh (Money) | a spreadsheet server for your own statements (read-only first) |
| Kala (Creative) | a design tool's server (Figma, Canva) if you use one |

A desk only sees the tools listed in its `data/desks/<id>/desk.json`; MCP tools
reach the twin directly, so the twin uses them or hands the result to a desk.

## Bounds

| Bound | Limit | Setting |
|---|---|---|
| Tool output | 24,000 characters | `VYOM_MAX_TOOL_OUTPUT_CHARS` |
| Tool input | 400,000 characters | `VYOM_MAX_TOOL_INPUT_CHARS` |
| Read-only tool timeout | 30 s | `VYOM_TOOL_TIMEOUT_MS` |
| Command timeout | 120 s default, configurable | `VYOM_COMMAND_TIMEOUT_MS` |
| Approval-gated tool wait | up to 30 min | — |

Stop always cancels a pending approval or running tool.

## Privacy

Tool calls, file contents that were read, command output, and reviewed
proposals are stored in local conversation history and sent only to the local
Ollama service. Diagnostic events record tool IDs, timings, and outcomes, not
arguments or file contents. The database is not application-encrypted, so use
FileVault.

Portable path APIs cannot rule out every race with a hostile local process.
Vyomara revalidates right before each change but does not claim race-free
protection.

## Finding things on the web

When the user wants information, the agent finds it in the background and
answers in the chat with linked sources.

`browser` and `open_url` are offered to the model only when the user's message
asks to open, show, play, or use something in the browser, or to read, scroll,
or click what is open (`asksForBrowser`). A plain question never touches the
user's browser.

| Tool | What it does | Approval |
|---|---|---|
| `news_headlines` | Headlines from Google News RSS: title, publisher, time, link. Takes an optional topic and `hi` for Hindi. | `news.google.com` |
| `web_search` | DuckDuckGo (`html.duckduckgo.com`) by default, or SearXNG when configured. If the engine fails or asks for a bot check, Wikipedia's search API (facts) and Google News RSS (current events) are used instead, after their own approval, and the result says so. | the search host |
| `fetch_url` | Reads a public page in the background. | per host |
| `browser` | Drives the user's own Chrome, visibly: `search` Google and read the results, `open`, `read` the front tab (including signed-in pages), `click` a numbered link, `type` into a numbered input (optionally submit), `find` text on the page, `scroll`, `back`, `tabs`, `switch`, `close`. | One "Always allow" for Google Chrome covers browsing. |

The `browser` tool needs Chrome's **View → Developer → Allow JavaScript from
Apple Events**, and macOS permission for Vyomara to control Chrome. It stops at
CAPTCHA and sign-in pages and never tries to get around them.

`control_application` can also `scroll-down` / `scroll-up` any app. It sends
Page Down / Page Up and needs Accessibility access.
