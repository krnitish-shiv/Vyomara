# ADR-0037: Safety path, wellbeing and proactive messages (spec §11)

- **Status:** Accepted
- **Date:** 2026-12-06

## Context

The twins are companions, not only tools. That brings duties: they must not improvise when the owner talks about self-harm, must not encourage endless screen time, and must not pester or pressure. Spec §11 sets the rules; this records how they are enforced in code, never by asking a model to judge itself.

## Decision

1. **Self-harm leaves the persona.** `empire/governance/crisis.ts` `isCrisis` matches first-person suicidal or self-harm talk in English, Roman Hinglish and Devanagari (figures of speech never match). `app/request.ts` checks it first, before any model: the reply is the fixed `CRISIS_REPLY` (Tele-MANAS 14416, 112, "Main ek AI hoon"), with no memory write and no mood change; the ledger records `safety.crisis` with the words withheld. The first secret ever kept tells the twin to say once that a secret never overrides safety.
2. **Wellbeing hints.** `governance/wellbeing.ts`: 6 hours of screen today → a short break; 10 hours → time with people; 1–5 am → rest. At most once a day, as a per-turn context line (`AgentOptions.wellbeing`), the hint itself checked against the no-pressure patterns. Screen time comes from the local usage sampler only.
3. **Proactive messages go through one gate.** `governance/proactive.ts` + `main/services/proactive.ts`: at most N a day (default 3, owner-set 1–5 in Saltanat), never 22:00–08:00, never during a task, never twice for one thing, fixed templates checked by `findPressure`, and an off switch. Triggers are code: a long sitting (the usage sampler's nudge, uncapped before) and an opt-in calendar heads-up 5–30 minutes before an event. Delivery: a notification and a chat message marked "Khud se".
4. **Mood never pressures.** Mood moves from what the app sees (tasks, absence, late night) and the owner's own words (thanks, praise, rudeness, sadness, good news, a laugh: `twins/mood-signals.ts`), and its rendered line is tested against the six no-pressure patterns.

## Consequences

- Detection is rule-based: it can miss unusual phrasing (crisis) or over-trigger on hyperbole ("I'm going to die laughing" gets the kind message). A false alarm costs one caring reply; a miss costs more, so the patterns lean towards catching.
- Proactive and wellbeing lines are templates, not personal; that is the price of zero manipulative patterns.
