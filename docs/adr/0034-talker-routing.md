# ADR-0034: Bounded routing to the fast talker

- **Status:** Accepted; amends the "No routing by regex" rule in CONTRIBUTING.md
- **Date:** 2026-11-29

## Context

Small talk on the 14B worker costs seconds before the first word. A small talker model (about 4B) answers chit-chat in under a second. Something must decide which model answers, before any model has run.

## Decision

1. A **bounded router** may send a request to the talker only when it is confidently chit-chat: short, no task verbs, no file, URL, number-heavy or lookup words, and no pending task in the conversation.
2. **When in doubt, the worker answers.** The router never blocks, rejects or rewrites a request, and never picks tools or desks.
3. The talker has **no tools**. If its reply shows the request needed work, the worker takes over (one hand-off, no loop).
4. Desk choice stays with the model (structured output), not with regex.
5. The routing eval (`evals/suites/routing`) must stay at 95% or more, with zero task requests sent to the talker.

## Consequences

- CONTRIBUTING's rule now reads: no regex routing of tools or desks; the only allowed pre-model route is this bounded talker route.
