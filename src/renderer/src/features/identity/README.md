# identity

The Pehchaan panel (spec §3.1, §3.2; code-organisation §5.3).

- `IdentityPanel.tsx`: the identity card editor (twin switch, fields, Save, Reset to default, preview of the text the twin reads every turn). IPC `vyomara:identity-*` (`src/main/ipc/identity.ts`).
- `SelfSection.tsx`: the evolving self below the card: the short note, Save, and the changelog (who changed it, when, summary, before/after) with Revert on each entry. IPC `vyomara:self-*` (`src/main/ipc/twin-state.ts`).
- `identity.css`: styles for both.
