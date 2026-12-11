# tools (layer 2)

Tool contracts (`contracts.ts`), the registry, the executor, the effect policy and default registration, plus one folder per tool group:

- `filesystem/` (list, read, tree, find, search, edit, path safety)
- `actions/` (shell, apps, URLs, browser, usage, approval memory)
- `web/` (fetch_url, web_search, news)
- `utility/` (clock, calculator, units, dates, this Mac, weather, rates, versions)
- `git/`, `mcp/`, `system/`, `problems/`, `vscode/`
- `image/`: `make_image` (approved; only registered when an image engine is configured).
- `planner/`: `planner`, the owner's Mac Calendar and Reminders (events, reminders read freely; add_event, add_reminder approved). Port types in `core/planner.ts`; the Mac side is `connectors/mac/planner.ts`.
- `mail/`: `mail`, the owner's Mac Mail (inbox list and read one message freely, with password/OTP-looking lines hidden; draft approved, then opened in Mail for the owner to send). There is no send action. Port types in `core/mail.ts`; the Mac side is `connectors/mac/mail.ts`.
- `mac-apps/`: `mac_apps`, the owner's Notes, Contacts, Music and Photos in one tool slot (search/read notes, look up contacts, now playing, albums and recent photo metadata freely; a new note and every playback change approved; nothing edited, deleted or exported). Port types in `core/mac-apps.ts`; the Mac side is `connectors/mac/apps.ts`.
- `messages/`: `draft_message`, WhatsApp and Slack drafts opened in the app for the owner to send (approved; no send). Port and deep-link builders in `core/messages.ts`; Mac side `connectors/mac/messages.ts`.
- `maps/`: `open_maps`, Apple Maps directions or a search (approved like `open_application`, `app:Maps` grant). `core/maps.ts`, `connectors/mac/maps.ts`.
- `shortcuts/`: `shortcuts`, list the owner's Shortcuts freely, run one by exact name after approval every time (full control still asks; ADR-0039). `core/shortcuts.ts`, `connectors/mac/shortcuts.ts`.
- `agent/` (plan, memory, explore, delegate: tools the agent uses on itself)

Import a group only through its `index.ts`. May import layers 0–1. `agent/delegate.ts` knows no desks: the app fills `DelegatePort.roster` (from `empire/desks`) and `run`.
Known cycle: `actions/validation.ts` ↔ `web/register.ts` (functions only, safe at runtime); it goes away when URL checks move to one place.
