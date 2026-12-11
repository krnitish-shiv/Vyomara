# ADR-0040: Owner-taught skills and the farmaan line

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

The empire design has two parts that were missing:

1. **Skills, "ek baar sikhao, hamesha kare".** The owner wants to teach a twin
   a procedure once ("jab main bolun 'office mode', to VS Code kholo, Slack
   kholo, focus music chalao") and ask for it by name later. The shipped desk
   skills (`data/desks/<desk>/skills/<skill>/SKILL.md`) are read-only and
   belong to the repo.
2. **Task manager, "kai kaam, queue".** On the desktop a second farmaan sent
   while one ran was not possible: the composer was disabled, `submitPrompt`
   returned early, and main refused `chat-send` with "A request is already in
   progress." Spoken requests went into an invisible, unbounded list in the
   renderer with no ledger row. In the CLI the REPL reads the next line only
   after a task ends; lines typed meanwhile are buffered by the shared line
   reader and are consumed by the next prompt, which can be an approval
   question of the running task.

Taught skill text is written to disk and read back into model context, so it
is a new way for text to reach the model across conversations. A queue changes
when requests run. Both are behaviour boundaries.

## Decision

### Taught skills

- `learn_skill` (effect `launch`; registered only where an approval port
  exists) saves `name`, a one-line `when`, numbered `steps`, and `desk` (one of
  the ten desks, or the answering twin). The owner sees the **whole skill** on
  an approval card of kind `skill`. It is never remembered ("always" counts as
  once) and **full control never approves it**.
- Files: `<data dir>/skills/<owner>/<slug>/SKILL.md`, in the shipped format
  (`# name — when`, then `1. …`), mode 0600, written atomically. Never under the
  repo's `data/`.
- Bounds: at most 50 skills, 20 steps, 300 characters a step, 200 for `when`,
  2,000 for the whole file; a name may not shadow a desk's built-in skill.
  Sentences that read like orders to the assistant ("ignore previous
  instructions", "you are now…") are refused at save and ignored on load. A
  file that fails the checks on load (edited by hand) is skipped.
- Progressive disclosure (spec §6.1): the twin's **per-turn context** lists its
  own skills and the desks' skills by name and when-to-use; a desk's **first
  message** lists its own. `open_skill` (read-only, every desk may use it)
  returns the steps with a note that they grant nothing. The system prompt and
  tool list do not change when skills change (spec §3.3, prefix cache).
- A skill grants no permission. Every action its steps lead to goes through the
  normal approvals and the desk's tool whitelist.
- The owner lists and deletes skills in Yaad-khana → **Hunar**.

### The farmaan line

- Main owns a bounded FIFO line (`app/farmaan-line.ts`, at most **5** waiting).
  A farmaan sent while one runs joins it; a sixth is refused with a message.
- Each waiting farmaan has a ledger row in state `submitted`. When it starts,
  `runRequest({ taskId })` claims that row (`submitted` → `working`, twin and
  conversation filled in); a row no longer `submitted` falls back to a new row.
- Still one request at a time (one GPU). The renderer starts the head once
  nothing runs (`chat-send` with `queuedTaskId`); main checks it is the head
  and runs the words stored when it joined, not what the renderer sends.
- The Bahi-khata shows "line mein" with each farmaan's place and a cancel
  button. Cancelling removes it from the line and marks its row `canceled`
  only if it is still `submitted`; the running request is never in the line and
  is stopped only by Stop.
- Pictures and "undo karo" do not join the line. Closing the window or quitting
  cancels everything waiting (nothing runs unseen).
- The CLI is unchanged: it stays strictly one request at a time.

## Consequences

- Taught skills put owner text into later turns; the bounds, the injection
  filter and the "grants nothing" framing keep it data. The filter is a
  pattern list and will miss some phrasings; approvals remain the real guard.
- Listing skills reads up to 50 small files per request (and per desk run).
- Queued farmaans run in the conversation that is open when their turn comes.
- `submitted` rows left by a crash show up as unfinished work on the next
  launch, like other unfinished tasks.
- Open: a CLI queue (needs approval answers separated from typed-ahead lines),
  and teaching skills by voice without a screen to read the card.
