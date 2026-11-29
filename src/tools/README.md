# tools (layer 2)

Tool contracts (`contracts.ts`), the registry, the executor, the effect policy and default registration, plus one folder per tool group:

- `filesystem/` (list, read, tree, find, search, edit, path safety)
- `actions/` (shell, apps, URLs, browser, usage, approval memory)
- `web/` (fetch_url, web_search, news)
- `utility/` (clock, calculator, units, dates, this Mac, weather, rates, versions)
- `git/`, `mcp/`, `system/`, `problems/`, `vscode/`
- `agent/` (plan, memory, explore, delegate: tools the agent uses on itself)

Import a group only through its `index.ts`. May import layers 0–1. `agent/delegate.ts` knows no desks: the app fills `DelegatePort.roster` (from `empire/desks`) and `run`.
Known cycle: `actions/validation.ts` ↔ `web/register.ts` (functions only, safe at runtime); it goes away when URL checks move to one place.
