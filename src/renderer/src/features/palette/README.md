# palette

Command palette (⌘K / Ctrl+K, code-organisation §5.3, padaav 1): type to jump to a twin, an action (new conversation, Incognito, listening), a panel (Yaad-khana, Pehchaan, History, Bahi-khata, Saltanat, Models, Permissions), a saved conversation or a memory.

- `CommandPalette.tsx` + `palette.css`: the dialog (combobox + listbox; arrows move, Enter runs, Escape closes without closing the panel behind it, focus goes back where it was).
- `palette.ts`: pure ranking (`rankCommands`): every typed word must match the label, keywords or hint; label starts and word starts rank first, then group order; at most `MAX_RESULTS`.

`ui/App.tsx` builds the commands (it owns the state they act on) and loads conversations and memories when the palette opens.
