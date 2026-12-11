# ADR-0039: Chat drafts, Maps, and the owner's Shortcuts (spec §6, Doot layer)

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

The empire design gives three desks a reach into the owner's apps: Sandesh
writes WhatsApp and Slack messages, Yatra shows routes, and Kavach controls
smart-home devices. None of these apps has a local API Vyomara can call
safely. Sending on the owner's behalf breaks the design's "bhejne se pehle aap
dekho". HomeKit has no command-line access; Apple's `shortcuts` command runs
shortcuts the owner made, and those can act on real devices (lights, AC, a
door lock).

## Decision

1. **Drafts, never sends.** `draft_message` opens a WhatsApp chat with the
   text typed in (`whatsapp://send`, or `https://wa.me/` when the app is
   missing), or opens Slack on a channel or person (`slack://channel`,
   `slack://user`) with the text on the clipboard, because Slack links cannot
   carry text. The approval card shows the app, the recipient, and the full
   text. There is no send argument anywhere, and results say `sent: false`.
2. **Maps is opening an app.** `open_maps` builds a `maps://` link and is
   approved like `open_application` (the "Open Maps" card; an `app:Maps`
   standing grant covers later calls; full control opens it at once).
3. **Running a Shortcut is controlling a device.** `shortcuts` lists names
   without approval. A run needs the owner's approval **every time**, naming
   the shortcut: there is no "always", and **full control still asks**
   (`fullControlAllows` refuses the `shortcut_run` system action). This adds a
   third item to ADR-0032's short list of steps that still ask. Only a name
   from the current list can run, passed as one argv item after `--`.
4. **No shell, no scripts.** All three run `/usr/bin/open`, `pbcopy`, or
   `/usr/bin/shortcuts` with an argument array; output is bounded.
5. **Desk tools, static list.** The tools are registered for every request
   (the system prompt and tool list stay identical, so Ollama's cached prefix
   holds) and appear on one desk card each: Sandesh, Yatra, Kavach.

## Consequences

- The owner always presses send; a Slack draft needs one paste (Cmd+V).
- Slack needs workspace and channel ids (`T…`, `C…`), which the model only
  has when the owner gave them; otherwise Slack just opens.
- WhatsApp numbers need a country code; a bare 10-digit number is refused
  rather than guessed.
- Home control is only as good as the owner's shortcuts and their names; with
  none, Kavach says so and suggests making one.
- Three more tool slots are used (about 47 of 64 with everything on).
