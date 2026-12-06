# data

Data the code loads, kept out of code so it can grow without code changes (docs/code-organisation.md §3.1).

- `twins/<id>.json`: each twin's default identity card (spec §3.1). The owner's edited copy in the app data folder (`twins/<id>.json`) wins. Loaded by `src/empire/twins/identity.ts`.
- `twins/self.json`: each twin's default evolving self (spec §3.2, ≤ ~300 tokens, Roman script). Changes are stored in `twin-state.db` with a changelog. Loaded by `src/empire/twins/self.ts`.
- `desks/<id>/desk.json`: a desk card (spec §6.1): id, number, name, domain, role, gender, delegable, formerly (old member ids), when (one catalog line), brief (static, ≤ 250 tokens), tools (whitelist), skills. Loaded and checked by `src/empire/desks/registry.ts`; add a new desk's import there. All ten desks are built: vishwa, khoj, sandesh, samay (planner: Calendar + Reminders), sandesh (mail: reads the inbox and opens drafts, never sends), kosh (money: never pays, general info only), griha (home and health: never diagnoses), yatra, guru (learning and career), kala (creative: no image engine yet, describes designs), kavach; badal is the opt-in cloud helper.
- `desks/<id>/skills/<skill>/SKILL.md`: one skill, first line `# name — one-line description` (the catalog line), body loaded on demand by `loadSkill`.
- Every skill in a desk folder is listed in its desk.json `skills` and has real steps (no placeholders left). Safety lives in the skill too: sandesh inbox drafts and never sends; kavach files and backup never delete; smart devices only through approved `mac_control` actions.
