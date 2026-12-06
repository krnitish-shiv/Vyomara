# safety

Where the safety rules of spec §10.1 and §11 live today:

- **Approvals and full control (ADR-0032):** `src/desktop/action-approval.ts` (action approvals: commands, apps, web, Mac controls, Calendar and Reminders additions, image jobs, mail drafts), `src/desktop/file-operation-approval.ts` (every file change reviewed), `src/desktop/full-control.ts` (the owner's full-control switch and what it still never allows), `src/desktop/change-journal.ts` (undo for file changes). They move into this folder in Step R9, after the milestone evals.
- **Self-harm path:** `../crisis.ts` (`isCrisis`, `CRISIS_REPLY` with Tele-MANAS 14416 and 112; secrets never override safety).
- **No pressure:** `../no-pressure.ts`. **Wellbeing:** `../wellbeing.ts`. **Proactive gate:** `../proactive.ts`.
- **Privacy wall for the cloud helper:** `../privacy.ts` (ADR-0035). **Leak check:** `../../memory/leak-check.ts`.
