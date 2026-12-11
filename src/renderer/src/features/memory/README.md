# features/memory

Yaad-khana, the owner's memory viewer (docs/code-organisation.md §5.3; spec §11).

- `YaadKhanaPanel.tsx`: one tab per twin (what that twin can read), grouped Niji / About the twin /
  About you / the world / projects with provenance; Pin, Edit, Forget; Export all; Forget today. A
  **Yaadein | Diary | Hunar** switch shows the twin's diary, or the taught skills, instead.
- `DiaryView.tsx`: the twin's nightly diary entries (spec §4.5), newest first; the owner can read,
  **Hide** (folded here, and no twin recalls it; IPC `vyomara:memory-hide`), **Show** again, or Forget.
- `TaughtSkillsView.tsx`: **Hunar**, the skills the owner taught the twins and desks (ADR-0040) with
  their steps and Delete (IPC `vyomara:skills-list`, `vyomara:skill-delete`). Teaching happens in chat.
- `yaad-khana.ts` (pure): `groupsFor` (diary entries excluded), `diaryFor`, `diaryDate`, `provenance`.
  Who can read an item comes from the main process (the SQL access rule); nothing here re-implements it.

May import only `core`, `voice/shared` and the IPC contract.
